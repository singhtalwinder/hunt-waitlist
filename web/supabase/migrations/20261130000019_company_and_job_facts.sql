-- Structured signals for matching.
--
-- Company facts live on `companies` (a few thousand rows, cheap to update). Job facts live in their own table for
-- the same reason `job_cities` does: `jobs` carries an HNSW vector index, so every row update re-inserts the row
-- into that graph and a backfill of tens of thousands of jobs takes hours.
--
-- Every fact is nullable and has an explicit "unknown": a model that can't tell must say so rather than guess, and
-- matching treats unknown as "no signal", never as a mismatch.

alter table public.companies
  add column if not exists company_type text,
  add column if not exists size_band text,
  add column if not exists founded_year integer,
  add column if not exists ownership text,
  add column if not exists business_model text,
  add column if not exists hq_country text,
  add column if not exists hq_city text,
  add column if not exists facts_confidence text,
  add column if not exists facts_source text,
  add column if not exists facts_at timestamptz;

alter table public.companies drop constraint if exists companies_facts_check;
alter table public.companies add constraint companies_facts_check check (
  (company_type is null or company_type in ('startup', 'scaleup', 'enterprise', 'smb', 'agency', 'research', 'nonprofit'))
  and (size_band is null or size_band in ('1-10', '11-50', '51-200', '201-1000', '1001-10000', '10000+'))
  and (founded_year is null or founded_year between 1500 and 2100)
  and (ownership is null or ownership in ('public', 'private', 'nonprofit', 'government'))
  and (business_model is null or business_model in ('b2b', 'b2c', 'both'))
  and (facts_confidence is null or facts_confidence in ('high', 'medium', 'low'))
  and (facts_source is null or facts_source in ('model', 'model_grounded', 'manual'))
);

create index if not exists companies_type_idx on public.companies (company_type) where status = 'active';

-- One row per job. `description_hash` is a hash of the text the facts were extracted from, so a changed
-- description is re-extracted and an unchanged one never costs a second model call.
create table if not exists public.job_facts (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  role_family text,
  seniority text,
  years_min integer check (years_min is null or years_min between 0 and 40),
  years_max integer check (years_max is null or years_max between 0 and 40),
  manages_people boolean,
  required_skills text[] not null default '{}',
  nice_skills text[] not null default '{}',
  education text check (education is null or education in ('none', 'high_school', 'vocational', 'bachelors', 'masters', 'phd')),
  visa_sponsorship text check (visa_sponsorship is null or visa_sponsorship in ('yes', 'no', 'unknown')),
  visa_evidence text,
  clearance text check (clearance is null or clearance in ('none', 'required', 'unknown')),
  languages text[] not null default '{}',
  travel text check (travel is null or travel in ('none', 'occasional', 'frequent', 'unknown')),
  on_call boolean,
  timezone_limit text,
  domain text,
  summary text,
  confidence text check (confidence is null or confidence in ('high', 'medium', 'low')),
  description_hash text not null,
  model text not null,
  extracted_at timestamptz not null default now()
);

create index if not exists job_facts_extracted_idx on public.job_facts (extracted_at);
alter table public.job_facts enable row level security; -- service role only, like the other engine tables
