-- The embed queue ("active, in region, enriched, no vector yet") scanned the whole jobs table, including every
-- vector, and hit the statement timeout once the backlog grew. This partial index covers exactly that query.
create index if not exists jobs_needs_embed_idx
  on public.jobs (first_seen_at desc)
  where status = 'active' and in_region and enriched_at is not null and embedding is null;
