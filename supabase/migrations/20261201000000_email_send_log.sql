-- The customer email send log (1 Dec 2026, hub suggestion 99). Additive only and idempotent: one table, and
-- hub_customer() replaced with the same body plus 'emails' and 'emails_since'.
--
-- Until now alwayscited kept no record of what it emailed to a customer. Each send point in the app writes one row here
-- after a successful send: the kind (this_week, login, invite, other), the recipient, the subject, the customer's slug and
-- the time. NEVER a body, a magic-link URL, a token or a code. History before the first row is not backfilled; the
-- agency view says "Logging started <date>" from the earliest row.
--
-- RLS on, no policies: nothing but the service role reads or writes it. The agency hub reads it through hub_customer()
-- (service role only, via the alwayscited-admin edge function); the customer-facing dashboard never does.

create table if not exists public.email_send_log (
  id          bigint generated always as identity primary key,
  sent_at     timestamptz not null default now(),
  kind        text not null check (kind in ('this_week', 'login', 'invite', 'other')),
  recipient   text not null check (char_length(recipient) between 3 and 254),
  subject     text not null check (char_length(subject) <= 300),
  client_slug text not null check (char_length(client_slug) between 1 and 100)
);
create index if not exists email_send_log_client_idx on public.email_send_log (client_slug, sent_at desc);
alter table public.email_send_log enable row level security;

CREATE OR REPLACE FUNCTION public.hub_customer(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $$
with c as (
  select id, account_id, slug, domain, brand_name, topic, market, tier, status, started_on, created_at, cluster_limit,
         question_limit, keyword_limit, trial_ends_at, trial_cancelled_at, payment_status, payment_status_at,
         payment_retry_at, payment_ended_at, payment_invoice_url
    from client_domains where slug = p_slug)
select case when not exists (select 1 from c) then jsonb_build_object('error', 'no_client') else jsonb_build_object(
  'generated_at', now(),
  'client', (select jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'domain', c.domain, 'brand_name', c.brand_name, 'topic', c.topic, 'market', c.market,
      'tier', c.tier, 'status', c.status, 'started_on', c.started_on, 'created_at', c.created_at,
      'cluster_limit', c.cluster_limit, 'question_limit', c.question_limit, 'keyword_limit', c.keyword_limit,
      'trial_ends_at', c.trial_ends_at, 'trial_cancelled_at', c.trial_cancelled_at,
      'payment_status', c.payment_status, 'payment_status_at', c.payment_status_at, 'payment_retry_at', c.payment_retry_at,
      'payment_ended_at', c.payment_ended_at, 'payment_invoice_url', c.payment_invoice_url) from c),
  'account', (select jsonb_build_object('email', lower(a.email), 'agency_name', a.agency_name, 'created_at', a.created_at)
      from accounts a join c on c.account_id = a.id),
  'members', coalesce((select jsonb_agg(jsonb_build_object('email', lower(m.email), 'role', m.role, 'last_login_at', m.last_login_at) order by m.created_at)
      from dashboard_members m join c on c.account_id = m.account_id where m.removed_at is null), '[]'::jsonb),
  'clusters', coalesce((select jsonb_agg(jsonb_build_object(
      'id', tc.id, 'name', tc.name, 'tier', tc.tier, 'started_on', tc.started_on, 'stopped_on', tc.stopped_on,
      'keyword', (select k.keyword from tracked_keywords k where k.id = tc.keyword_id),
      'target', (select kp.url from key_pages kp where kp.client_domain_id = tc.client_domain_id and kp.removed_on is null
                   and kp.origin = 'member' and tc.id = any(kp.cluster_ids) order by kp.added_on desc limit 1),
      'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'note', g.note, 'terms', g.terms) order by g.position)
          from keyword_groups g where g.cluster_id = tc.id and g.stopped_on is null), '[]'::jsonb),
      'keywords', coalesce((select jsonb_agg(jsonb_build_object('keyword', k.keyword, 'volume', k.search_volume, 'intent', k.intent,
          'group_id', k.group_id, 'added_on', k.added_on) order by k.added_on, k.keyword)
          from tracked_keywords k where k.cluster_id = tc.id and k.stopped_on is null), '[]'::jsonb),
      'prompts', coalesce((select jsonb_agg(jsonb_build_object('text', q.text, 'angle', q.angle, 'origin', coalesce(q.origin_kind, q.source),
          'group_id', q.group_id, 'added_on', q.added_on) order by q.added_on, q.text)
          from tracked_questions q where q.cluster_id = tc.id and q.stopped_on is null), '[]'::jsonb)
    ) order by tc.started_on, tc.name) from tracked_clusters tc join c on c.id = tc.client_domain_id where tc.stopped_on is null), '[]'::jsonb),
  'placements', coalesce((select jsonb_agg(jsonb_build_object('cluster_id', p.cluster_id, 'kind', p.kind, 'status', p.status, 'url', p.url,
      'domain', p.domain, 'anchor_text', p.anchor_text, 'scheduled_on', p.scheduled_on, 'live_on', p.live_on, 'internal_note', p.internal_note) order by p.created_at desc)
      from placements p join c on c.id = p.client_domain_id where p.status <> 'removed'), '[]'::jsonb),
  'runs', (select jsonb_build_object('count', count(*), 'first', min(r.run_date), 'last', max(r.run_date),
      'last_status', (select r2.status from tracking_runs r2 join c on c.id = r2.client_domain_id order by r2.run_date desc limit 1))
      from tracking_runs r join c on c.id = r.client_domain_id),
  'orders', coalesce((select jsonb_agg(jsonb_build_object('tier', o.tier, 'quantity', o.quantity, 'market', o.market, 'amount_total', o.amount_total,
      'currency', o.currency, 'created_at', o.created_at, 'trial_ends_at', o.trial_ends_at,
      'stripe_customer_id', o.stripe_customer_id, 'stripe_subscription_id', o.stripe_subscription_id) order by o.created_at desc)
      from orders o join c on c.id = o.client_domain_id), '[]'::jsonb),
  'view_as', (select jsonb_build_object('count', count(*), 'last_at', max(v.created_at), 'last_by', (array_agg(v.created_by order by v.created_at desc))[1])
      from dashboard_view_tokens v join c on c.id = v.client_domain_id),
  -- the send log (1 Dec 2026, hub suggestion 99): the last 50 emails sent for this customer, newest first, and when
  -- logging began. Type, recipient and subject only - no body, link or token is ever stored.
  'emails', coalesce((select jsonb_agg(jsonb_build_object('sent_at', e.sent_at, 'kind', e.kind, 'recipient', e.recipient, 'subject', e.subject) order by e.sent_at desc)
      from (select l.sent_at, l.kind, l.recipient, l.subject from email_send_log l where l.client_slug = p_slug order by l.sent_at desc limit 50) e), '[]'::jsonb),
  'emails_since', (select min(sent_at) from email_send_log)
) end
$$
;

revoke all on function public.hub_customer(text) from public, anon, authenticated;
grant execute on function public.hub_customer(text) to service_role;
