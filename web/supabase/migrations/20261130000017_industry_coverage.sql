-- Industry coverage: companies gain an industry, the method and discovery-source lists grow, and
-- role_family stays free text (new families are code-side only).

alter table public.companies
  add column if not exists industry text;

alter table public.companies drop constraint if exists companies_industry_check;
alter table public.companies add constraint companies_industry_check check (
  industry is null or industry in (
    'software_internet',
    'hardware_semiconductors',
    'telecom',
    'financial_services',
    'insurance',
    'healthcare_providers',
    'pharma_biotech',
    'medical_devices',
    'education',
    'retail_ecommerce',
    'consumer_goods',
    'food_beverage',
    'hospitality_travel',
    'media_entertainment',
    'advertising_marketing',
    'professional_services',
    'staffing',
    'real_estate_construction',
    'manufacturing_industrial',
    'automotive',
    'aerospace_defense',
    'energy_utilities',
    'transportation_logistics',
    'agriculture_environment',
    'nonprofit_government',
    'other'
  )
);

create index if not exists companies_industry_idx on public.companies (industry) where status = 'active';

alter table public.companies drop constraint if exists companies_discovered_from_check;
alter table public.companies add constraint companies_discovered_from_check check (
  discovered_from in (
    'seed', 'yc', 'outbound_link', 'ats_probe', 'manual',
    'hn_hiring', 'simplify', 'remote_in_tech',
    'industry_seeds', 'wikidata'
  )
);

alter table public.company_sources drop constraint if exists company_sources_method_check;
alter table public.company_sources add constraint company_sources_method_check check (
  method in (
    'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'workday',
    'oracle', 'icims', 'personio', 'teamtailor', 'breezy', 'pinpoint', 'bamboohr',
    'jsonld', 'sitemap', 'html', 'browser', 'llm'
  )
);
