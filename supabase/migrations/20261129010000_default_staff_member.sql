-- 29 Nov 2026 (Danny, via Dispatch): team@nomadadigital.co.uk is a read-only staff member of EVERY customer dashboard, so QA and
-- Noma can open any of them with one sign-in. Customers never see it (settings-data.ts hides every @nomadadigital.co.uk row) and it
-- takes no seat (team.ts). data@ stays for platform connections only and gets no login.
--
-- Additive only: one function, one trigger, and a backfill that adds the row to each account that has none live (and revives one
-- that was removed). Owners and the CSM keep their own named rows on top. A viewer, never mailed (this_week_opt_out; the
-- lifecycle mails go to owners and the weekly mail to owners and editors).

create or replace function public.add_default_staff_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.dashboard_members (account_id, email, name, role, invited_by, this_week_opt_out)
  values (new.id, 'team@nomadadigital.co.uk', 'Nomada staff (read-only)', 'viewer', 'default-staff', true)
  on conflict (account_id, email) do nothing;
  return new;
end;
$$;

revoke all on function public.add_default_staff_member() from public, anon, authenticated;
grant execute on function public.add_default_staff_member() to service_role;

drop trigger if exists accounts_default_staff_member on public.accounts;
create trigger accounts_default_staff_member
  after insert on public.accounts
  for each row execute function public.add_default_staff_member();

-- Backfill: every account that has a dashboard and no live team@ row.
insert into public.dashboard_members (account_id, email, name, role, invited_by, this_week_opt_out)
select a.id, 'team@nomadadigital.co.uk', 'Nomada staff (read-only)', 'viewer', 'default-staff', true
from public.accounts a
where exists (select 1 from public.client_domains d where d.account_id = a.id)
on conflict (account_id, email) do update
  set removed_at = null, removed_by = null
  where public.dashboard_members.removed_at is not null;
