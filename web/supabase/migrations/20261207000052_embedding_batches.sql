-- Embeddings through the Batch API, and only for jobs someone could be shown.
--
-- Every posting used to be embedded straight away if any candidate wanted its country. That was the largest single line
-- on the Gemini bill, and most of those vectors were never searched: a candidate who wants accountancy roles in London
-- is never shortlisted against a warehouse job in London. Now a job is embedded only if at least one onboarded
-- candidate's own hard filters (the ones `shortlist_jobs` applies) would let it through, and the work goes to the
-- Batch API at half price instead of one request at a time.
--
-- `job_embedding_claims` is the bookkeeping, like the `batching` / `batch:<name>` claims on `job_facts`: a job is claimed
-- when it is put in a batch, so it is not sent twice, and the claim is deleted once the vector is stored (or the batch
-- failed). `embedding_batches` remembers each batch for the daily cap and for finding batches still to collect. It lives
-- apart from `jobs` because that table's vector index makes row updates slow.
--
-- `jobs.embedding_hash` is a hash of the text a stored vector was built from. Enrichment used to clear the vector every
-- time a posting was re-enriched, even when the text the vector comes from had not changed; now it clears it only when
-- the hash differs. Vectors stored before this column existed have no hash, so each is rebuilt once, as before.
--
-- Apply this before deploying code that calls `jobs_needing_embedding` or reads `embedding_hash`.

alter table public.jobs add column if not exists embedding_hash text;

create table if not exists public.embedding_batches (
  name text primary key,
  size integer not null,
  created_at timestamptz not null default now()
);
create index if not exists embedding_batches_created_idx on public.embedding_batches (created_at);

-- `batch` is 'claiming' between claiming a job and the batch being created, then the batch's name. `text_hash` is the
-- hash of the text that was sent, stored with the vector when the answer comes back.
create table if not exists public.job_embedding_claims (
  job_id uuid primary key references public.jobs(id) on delete cascade,
  batch text not null,
  text_hash text not null,
  claimed_at timestamptz not null default now()
);
create index if not exists job_embedding_claims_batch_idx on public.job_embedding_claims (batch);

alter table public.embedding_batches enable row level security; -- service role only, like the other engine tables
alter table public.job_embedding_claims enable row level security;

-- A json array of strings as text[]; null for anything else (missing key, json null), which callers read as "no limit".
create or replace function public.jsonb_text_array(j jsonb)
returns text[]
language sql immutable parallel safe
as $$
  select case when jsonb_typeof(j) = 'array' then array(select jsonb_array_elements_text(j)) end;
$$;

-- The next jobs to embed, newest first: active, in region, enriched, without a vector, not already in a batch, and
-- passing the hard filters of at least one candidate.
--
-- `p_candidates` is a json array with one object per candidate:
--   countries, scopes     where they want to work, and the remote scopes that reach them (`reachFilter` in demand.ts)
--   regions, workplaces, seniorities, families, employment_types, exclude_industries
--                         the same limits `shortlist_jobs` takes; a missing or null one means no limit
-- Each limit lets through what `shortlist_jobs` does (a job with no level, an unclassified family, and so on), so a job
-- someone could be shown is never left out. An empty array embeds nothing. Null embeds everything, for manual backfills.
create or replace function public.jobs_needing_embedding(p_limit integer default 200, p_candidates jsonb default null)
returns table (id uuid, title text, description text, location_raw text, skills text[], seniority text, role_family text, company_name text)
language sql stable security definer set search_path = public as $$
  -- The filters are read once, not once per job: most unembedded jobs are ones nobody wants, and every run looks at them.
  with cand as materialized (
    select
      coalesce(public.jsonb_text_array(f.v -> 'countries'), '{}') as countries,
      coalesce(public.jsonb_text_array(f.v -> 'scopes'), '{}') as scopes,
      public.jsonb_text_array(f.v -> 'regions') as regions,
      public.jsonb_text_array(f.v -> 'workplaces') as workplaces,
      public.jsonb_text_array(f.v -> 'seniorities') as seniorities,
      public.jsonb_text_array(f.v -> 'families') as families,
      public.jsonb_text_array(f.v -> 'employment_types') as employment_types,
      public.jsonb_text_array(f.v -> 'exclude_industries') as exclude_industries
    from jsonb_array_elements(coalesce(p_candidates, '[]'::jsonb)) as f(v)
  )
  select j.id, j.title, j.description, j.location_raw, j.skills, j.seniority, j.role_family, c.name
  from public.jobs j
  join public.companies c on c.id = j.company_id
  where j.status = 'active'
    and j.in_region
    and j.enriched_at is not null
    and j.embedding is null
    and (
      p_candidates is null
      or exists (
        select 1 from cand a
        where (
            j.countries && a.countries
            or (
              coalesce(j.workplace, 'unknown') = 'remote'
              and (j.remote_scope is null or j.remote_scope = 'global' or j.remote_scope = any(a.scopes))
            )
          )
          and (a.regions is null or j.regions && a.regions or j.remote_scope = 'global')
          and (a.workplaces is null or j.workplace = any(a.workplaces) or j.workplace = 'unknown')
          and (a.seniorities is null or j.seniority is null or j.seniority = any(a.seniorities))
          and (a.families is null or j.role_family is null or j.role_family = 'other' or j.role_family = any(a.families))
          and (
            a.employment_types is null
            or j.employment_type is null
            or j.employment_type = any(a.employment_types)
            or (j.employment_type = 'temporary' and a.employment_types && array['contract']::text[])
          )
          and (
            a.exclude_industries is null
            or c.industry is null
            or not (c.industry = any(a.exclude_industries))
          )
      )
    )
    and not exists (select 1 from public.job_embedding_claims k where k.job_id = j.id)
  order by j.first_seen_at desc
  limit greatest(p_limit, 0);
$$;

revoke execute on function public.jobs_needing_embedding(integer, jsonb) from anon, authenticated, public;
grant execute on function public.jobs_needing_embedding(integer, jsonb) to service_role;
