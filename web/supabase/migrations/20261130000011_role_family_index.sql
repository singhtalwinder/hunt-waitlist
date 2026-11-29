-- The landing page counts open roles per role family. Without an index these exact counts scan the whole jobs
-- table and hit the statement timeout, so some categories silently drop off the page.
create index if not exists jobs_active_role_family_idx on public.jobs (role_family) where status = 'active';
