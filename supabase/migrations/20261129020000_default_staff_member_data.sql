-- 29 Nov 2026 (Danny, via Dispatch): the default read-only staff member is data@nomadadigital.co.uk, not team@. Same rules as
-- 20261129010000: hidden from customers (settings-data.ts hides every @nomadadigital.co.uk row), takes no seat, a viewer that is never mailed,
-- and still the address customers add on Google/Bing for platform connections (dash/connect.ts).
--
-- Additive: the trigger function now adds data@, every account with a dashboard gets a live data@ row (a removed one is revived),
-- and team@'s rows are removed the way members always are, by removed_at, never deleted. Common keeps an editor row, as team@ had
-- for the independent QA run, until QA is done.

create or replace function public.add_default_staff_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.dashboard_members (account_id, email, name, role, invited_by, this_week_opt_out)
  values (new.id, 'data@nomadadigital.co.uk', 'Nomada staff (read-only)', 'viewer', 'default-staff', true)
  on conflict (account_id, email) do nothing;
  return new;
end;
$$;

revoke all on function public.add_default_staff_member() from public, anon, authenticated;
grant execute on function public.add_default_staff_member() to service_role;

insert into public.dashboard_members (account_id, email, name, role, invited_by, this_week_opt_out)
select a.id, 'data@nomadadigital.co.uk', 'Nomada staff (read-only)', 'viewer', 'default-staff', true
from public.accounts a
where exists (select 1 from public.client_domains d where d.account_id = a.id)
on conflict (account_id, email) do update
  set removed_at = null, removed_by = null
  where public.dashboard_members.removed_at is not null;

update public.dashboard_members m
set role = 'editor'
from public.client_domains d
where d.account_id = m.account_id and d.slug = 'common-agency' and m.email = 'data@nomadadigital.co.uk' and m.removed_at is null;

update public.dashboard_members
set removed_at = now(), removed_by = 'default-staff-switch'
where email = 'team@nomadadigital.co.uk' and removed_at is null and invited_by in ('default-staff', 'qa-setup 2026-11-27');
