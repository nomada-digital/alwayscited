-- "How well do you articulate your experience?" (Danny, 20 Dec 2026): the case study and testimonial gap view on every
-- customer dashboard (src/app/dashboards/[client]/proof). Additive only: four new tables, nothing altered or dropped.
--
-- proof_audits   one row per audit run. Append only: the latest run per client is what shows, older runs stay for history.
-- proof_items    one row per case study, testimonial or review found, with the four checks, the snippet behind each tick
--                (evidence) and the agency's correction (override, shown as the final value; the auto value stays).
-- proof_gaps     one row per service or sector the site sells, with how many proof pieces map to it.
-- proof_actions  what we are doing about it this month. Archived, never deleted.
--
-- Service-role only, as schema_delivered: RLS on, no policies. The dashboards host reads through the server (a customer
-- sees only their own client_domain_id, chosen by the page's session), and staff write through the view-as route.
-- internal_note columns are staff only: no customer query selects them (proof-data.ts, tested).
create table if not exists public.proof_audits (
  id               uuid primary key default gen_random_uuid(),
  client_domain_id uuid not null references public.client_domains(id) on delete cascade,
  run_at           timestamptz not null default now(),
  source           text not null default 'auto' check (source in ('auto','manual')),
  pages_read       integer not null default 0 check (pages_read >= 0),
  summary          jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object'),
  created_by       text not null default 'auto-audit'
);
create index if not exists proof_audits_client_idx on public.proof_audits (client_domain_id, run_at desc);

create table if not exists public.proof_items (
  id                  uuid primary key default gen_random_uuid(),
  audit_id            uuid not null references public.proof_audits(id) on delete cascade,
  client_domain_id    uuid not null references public.client_domains(id) on delete cascade,
  kind                text not null check (kind in ('case_study','testimonial','review')),
  title               text,
  quote               text,
  person              text,
  role                text,
  organisation        text,
  url                 text,
  own_page            boolean not null default false,
  problem_first       boolean not null default false,
  has_numbers         boolean not null default false,
  named_quote         boolean not null default false,
  linked_from_service boolean not null default false,
  linked_from         text[] not null default '{}',
  services            text[] not null default '{}',
  evidence            jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence) = 'object'),
  override            jsonb not null default '{}'::jsonb check (jsonb_typeof(override) = 'object'),
  internal_note       text check (internal_note is null or char_length(internal_note) <= 2000)
);
create index if not exists proof_items_audit_idx on public.proof_items (audit_id);
create index if not exists proof_items_client_idx on public.proof_items (client_domain_id);

create table if not exists public.proof_gaps (
  id               uuid primary key default gen_random_uuid(),
  audit_id         uuid not null references public.proof_audits(id) on delete cascade,
  client_domain_id uuid not null references public.client_domains(id) on delete cascade,
  label            text not null,
  kind             text not null check (kind in ('service','sector')),
  proof_count      integer not null default 0 check (proof_count >= 0),
  sold_on_url      text
);
create index if not exists proof_gaps_audit_idx on public.proof_gaps (audit_id);

create table if not exists public.proof_actions (
  id               uuid primary key default gen_random_uuid(),
  client_domain_id uuid not null references public.client_domains(id) on delete cascade,
  month            date not null,
  title            text not null check (char_length(title) between 3 and 200),
  detail           text check (detail is null or char_length(detail) <= 1000),
  status           text not null default 'planned' check (status in ('planned','in_progress','with_you','done')),
  needs_client     boolean not null default false,
  brief_id         text,
  internal_note    text check (internal_note is null or char_length(internal_note) <= 2000),
  created_by       text not null default 'nomada',
  created_at       timestamptz not null default now(),
  archived_at      timestamptz
);
create index if not exists proof_actions_client_idx on public.proof_actions (client_domain_id, month desc);

alter table public.proof_audits enable row level security;
alter table public.proof_items enable row level security;
alter table public.proof_gaps enable row level security;
alter table public.proof_actions enable row level security;
