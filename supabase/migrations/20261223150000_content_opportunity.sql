-- "Content opportunity this month" (Danny, 23 Dec 2026): monthly on-site suggestions with a theme, a status read from
-- the customer's own site, a staff hold, and a per-customer setting for who makes the change. Additive only: new
-- columns on proof_actions and one new table. Nothing is altered or removed, and the code in production selects
-- named columns, so none of this changes what a customer sees until the preview is released.
alter table public.proof_actions add column if not exists theme text check (theme is null or theme in ('case_studies','faqs','video','site_structure','other'));
alter table public.proof_actions add column if not exists position smallint not null default 100;
alter table public.proof_actions add column if not exists prompt text check (prompt is null or char_length(prompt) <= 6000);
alter table public.proof_actions add column if not exists held boolean not null default false;
alter table public.proof_actions add column if not exists hold_reason text check (hold_reason is null or char_length(hold_reason) <= 500);
-- what the checker looks for, and what it last found (evidence: address and short snippet)
alter table public.proof_actions add column if not exists check_spec jsonb check (check_spec is null or jsonb_typeof(check_spec) = 'object');
alter table public.proof_actions add column if not exists check_state jsonb check (check_state is null or jsonb_typeof(check_state) = 'object');
-- set when a staff member sets the status: the checker never changes it after that
alter table public.proof_actions add column if not exists status_set_by text;

-- Who makes the on-site changes. Service role only: RLS on, no policies. No row reads as "the customer, not confirmed".
create table if not exists public.client_onsite (
  client_domain_id uuid primary key references public.client_domains(id) on delete cascade,
  made_by          text not null default 'customer' check (made_by in ('us','customer','customer_agency')),
  confirmed        boolean not null default false,
  uses_claude      boolean not null default false,
  site_mode        text not null default 'live' check (site_mode in ('live','redesign')),
  updated_at       timestamptz not null default now(),
  updated_by       text not null default 'nomada'
);
alter table public.client_onsite enable row level security;
