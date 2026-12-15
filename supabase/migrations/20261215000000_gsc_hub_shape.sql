-- Search Console at the same depth the hub reads for its own clients (Danny, 15 Dec 2026: "we should be able to see
-- the same level of data for them as well"). mor, common-agency and volunteero connected Search Console with their
-- own Google sign-in, sealed in gsc_tokens, which only this app can open. Until now only daily site totals were kept
-- (gsc_daily). This adds the page level and Google's generative AI scope (AI Overviews and AI Mode), stored here as
-- Google answers them for the whole property; the hub's edge function sync-alwayscited-gsc reads them with the project
-- service key, applies each client's path_scope and writes the hub's own gsc_* tables. No token leaves this project.
--
-- Additive only: three new tables and four new columns. Like every integration table: RLS on, no policies, read and
-- written by the server alone (service role).
--
-- Rollback (nothing else reads these, so it is safe at any time):
--   alter table public.integration_connections drop column if exists hub_pages_from, drop column if exists hub_ai_from,
--     drop column if exists hub_pulled_at, drop column if exists hub_pull_error;
--   drop table if exists public.gsc_ai_page_days, public.gsc_ai_days, public.gsc_page_days;

-- Search Console by day and page, web search. page is the hub's key: host without www, path without a trailing slash,
-- no scheme, query or fragment. position is impression-weighted over the rows folded into the key.
create table if not exists public.gsc_page_days (
  client_domain_id uuid not null references public.client_domains(id) on delete cascade,
  day              date not null,
  page             text not null check (char_length(page) between 1 and 1000),
  clicks           int not null default 0 check (clicks >= 0),
  impressions      int not null default 0 check (impressions >= 0),
  position         numeric(7,2),
  pulled_at        timestamptz not null default now(),
  primary key (client_domain_id, day, page)
);

-- Generative AI scope, whole property by day. surface: 'search' (AI Overviews and AI Mode in web search) or 'discover'.
create table if not exists public.gsc_ai_days (
  client_domain_id uuid not null references public.client_domains(id) on delete cascade,
  day              date not null,
  surface          text not null check (surface in ('search', 'discover')),
  clicks           int not null default 0 check (clicks >= 0),
  impressions      int not null default 0 check (impressions >= 0),
  pulled_at        timestamptz not null default now(),
  primary key (client_domain_id, day, surface)
);

-- Generative AI scope by day and page.
create table if not exists public.gsc_ai_page_days (
  client_domain_id uuid not null references public.client_domains(id) on delete cascade,
  day              date not null,
  surface          text not null check (surface in ('search', 'discover')),
  page             text not null check (char_length(page) between 1 and 1000),
  clicks           int not null default 0 check (clicks >= 0),
  impressions      int not null default 0 check (impressions >= 0),
  pulled_at        timestamptz not null default now(),
  primary key (client_domain_id, day, surface, page)
);

create index if not exists gsc_page_days_client_day_idx on public.gsc_page_days (client_domain_id, day desc);
create index if not exists gsc_ai_page_days_client_day_idx on public.gsc_ai_page_days (client_domain_id, day desc);

alter table public.gsc_page_days enable row level security;
alter table public.gsc_ai_days enable row level security;
alter table public.gsc_ai_page_days enable row level security;

-- Where each walk back through history has got to (the earliest day held), when the last pull finished and what stopped it.
alter table public.integration_connections add column if not exists hub_pages_from date;
alter table public.integration_connections add column if not exists hub_ai_from date;
alter table public.integration_connections add column if not exists hub_pulled_at timestamptz;
alter table public.integration_connections add column if not exists hub_pull_error text check (hub_pull_error is null or char_length(hub_pull_error) <= 500);
