-- "Sectors your work proves but your site doesn't say" (Danny, 20 Dec 2026): the fifth block of the experience section
-- (src/app/dashboards/[client]/proof). Additive only: one new table, nothing altered or dropped.
--
-- proof_sectors  one row per sector (B2C: customer type or use) that a client's case studies, reviews or stories prove,
--                per audit run. Append only: a re-run inserts a new set with a later run_at and the page shows the newest
--                set for the audit; older runs stay for history. The data shape is shared with the hub, which copies these
--                rows for shared clients, so the columns are the contract.
--   proof_item_ids  the proof_items rows that prove it (same audit)
--   claimed         the site already says it: a sector page, or a service page clearly saying "for <sector>"
--   claimed_url     where it says so
--   search_term     the best "[service] for [sector]" search, volume its monthly Google searches in the customer's market
--                   (null = no volume data, never zero), volume_source where and when it was read
--   recommendation  new_page | say_clearly | link_existing, by the rule in src/lib/proof/rules.ts
--   override        the agency's correction (recommendation) and, once accepted, the planned action it created
--   detail          service, service_url, market, claimed_kind, claimed_evidence
--
-- Service-role only, as the other proof tables: RLS on, no policies. internal_note is staff only.
create table if not exists public.proof_sectors (
  id               uuid primary key default gen_random_uuid(),
  audit_id         uuid not null references public.proof_audits(id) on delete cascade,
  client_domain_id uuid not null references public.client_domains(id) on delete cascade,
  run_at           timestamptz not null default now(),
  sector           text not null check (char_length(sector) between 2 and 120),
  proof_item_ids   uuid[] not null default '{}',
  claimed          boolean not null default false,
  claimed_url      text,
  search_term      text,
  volume           integer check (volume is null or volume >= 0),
  volume_source    text,
  recommendation   text not null check (recommendation in ('new_page','say_clearly','link_existing')),
  override         jsonb not null default '{}'::jsonb check (jsonb_typeof(override) = 'object'),
  detail           jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  internal_note    text check (internal_note is null or char_length(internal_note) <= 2000)
);
create index if not exists proof_sectors_audit_idx on public.proof_sectors (audit_id, run_at desc);
create index if not exists proof_sectors_client_idx on public.proof_sectors (client_domain_id);

alter table public.proof_sectors enable row level security;
