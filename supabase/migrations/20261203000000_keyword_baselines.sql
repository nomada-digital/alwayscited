-- Since-we-started keyword positions, mirrored from the hub (public.keyword_baselines there) by the hub's daily run (sync-alwayscited-tracking).
-- A row replaces the keyword's first tracked reading as "since we started" on the managed dashboard. The hub is the source: rows are upserted by hub_id and
-- a retired hub row is deleted here. Read with the service role only; no client policy.
create table if not exists keyword_baselines (
  hub_id bigint primary key,
  client_domain_id uuid not null references client_domains(id) on delete cascade,
  keyword text not null,
  position integer,                 -- null = outside the top 100 that day
  on_date date not null,
  synced_at timestamptz not null default now()
);
create index if not exists keyword_baselines_client on keyword_baselines (client_domain_id);
alter table keyword_baselines enable row level security;
