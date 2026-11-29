import type { Metadata } from "next";
import Link from "next/link";

import GoogleConnect from "@/components/dash/GoogleConnect";
import { PageHead } from "@/components/dash/Shell";
import TierName from "@/components/TierName";
import { pageData } from "@/lib/dash/page-data";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ADMIN_LIMITS } from "@/lib/tracking/decide";
import { isStaffEmail } from "@/lib/dash/staff";
import { NAME_PART_MAX, TEAM_WHY, fullName, readTeam, teamPowers, teamWhy } from "@/lib/tracking/team";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings", robots: { index: false, follow: false } };

const DONE: Record<string, string> = { invited: "Invited. They get an email with a sign-in link.", removed: "Removed. They can no longer sign in to this dashboard.", role: "Role changed.", named: "Name saved." };

/**
 * Settings on the dashboards host (18 Oct 2026 brief 2d): who can see this
 * dashboard (#members), email (#email) and the plan (#plan, which is the Plan
 * page's: billing, packs, switching plan). The team forms post to the member
 * route /app's Settings used (team.ts holds every rule) with from=dash, which
 * brings them back here.
 */
export default async function Settings({ params, searchParams }: { params: Promise<{ client: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client: slug } = await params;
  const sp = await searchParams;
  const { raw, ws, base, demo, viewAs, email } = await pageData(slug);
  const readOnly = demo || !!viewAs;
  // 10 Nov 2026 (Danny): owners and editors invite and remove editors and viewers; only owners touch owners, roles and
  // names. The same rules the member route runs (team.ts refuseActorOn); read-only views get none of them.
  const can = teamPowers(readOnly ? "viewer" : raw.role);
  let team: { email: string; role: string; first?: string | null; last?: string | null }[] | null = null;
  // View-as comes back demo: true too (page-data.ts, every write path off), so a demo link is demo without viewAs.
  // 9 Nov 2026: this read was gated on !demo alone, so every view-as Settings said the team could not be read.
  // View-as lists the owner's team read-only (a viewer's powers above); a demo link has no real team to list.
  if (!demo || viewAs) {
    // The account is read here, server-side only, to read the team; it is never rendered (as the member route reads it).
    const { data: row, error: aErr } = await supabaseAdmin().from("client_domains").select("account_id").eq("id", raw.client.id).maybeSingle();
    const t = row && !aErr ? await readTeam(supabaseAdmin(), row.account_id as string) : null;
    // Nomada staff (data@ by default, the owner's and the CSM's own rows) are on every dashboard and are never listed to the customer (29 Nov 2026).
    team = t && typeof t !== "string" ? t.rows.filter((r) => r.removed_at === null && (!r.clients || r.clients.includes(raw.client.id)) && !isStaffEmail(r.email)) : null;
    if (team === null) console.error(`[settings] ${slug}: ${aErr ? `Could not read the account: ${aErr.message}` : !row ? "no client_domains row" : typeof t === "string" ? t : "no team"}`);
  }
  const done = typeof sp.team === "string" ? (DONE[sp.team] ?? null) : null;
  const why = sp.team === "refused" ? teamWhy(sp.why) : null;
  return (
    <>
      <PageHead micro="Settings" title="Settings" intro="Who can see this dashboard, the emails it sends, and your plan." />
      <div className="dash-card" id="members">
        <h2>Team</h2>
        <p className="intro">Everyone here signs in with a link to their own email address. Owners and editors invite and remove people; only owners change owners, roles and names. Editors change what is tracked; viewers read.</p>
        {done ? <div className="banner" role="status" style={{ marginTop: 10 }}>{done}</div> : null}
        {why ? <div className="field-err" role="alert">{TEAM_WHY[why]}</div> : null}
        {team === null ? <p className="faint">The team could not be read just now.</p> : (
          <div className="tbl-wrap" style={{ marginTop: 10 }}>
            <table className="tbl">
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {team.map((m) => (
                  <tr key={m.email}>
                    <td>
                      {fullName(m.first, m.last) ?? <span className="faint">No name yet</span>}
                      {can.names ? (
                        // 7 Nov 2026: a first name is required, a last name optional; the owner sets either for anyone here.
                        <details style={{ marginTop: 4 }}>
                          <summary className="muted" style={{ fontSize: 12, cursor: "pointer" }}>{m.first ? "Edit name" : "Add name"}</summary>
                          <form method="post" action={`/api/app/${slug}/member`} style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                            <input type="hidden" name="from" value="dash" maxLength={ADMIN_LIMITS.email} />
                            <input type="hidden" name="op" value="name" maxLength={ADMIN_LIMITS.email} />
                            <input type="hidden" name="email" value={m.email} maxLength={ADMIN_LIMITS.email} />
                            <input className="field" name="first" required defaultValue={m.first ?? ""} placeholder="First name" aria-label="First name" maxLength={NAME_PART_MAX} style={{ flex: "1 1 120px" }} />
                            <input className="field" name="last" defaultValue={m.last ?? ""} placeholder="Last name (optional)" aria-label="Last name, optional" maxLength={NAME_PART_MAX} style={{ flex: "1 1 120px" }} />
                            <button className="btn sm">Save</button>
                          </form>
                        </details>
                      ) : null}
                    </td>
                    <td style={{ overflowWrap: "anywhere" }}>{m.email}</td>
                    <td className="muted">{m.role}</td>
                    <td className="r">
                      {can.remove(m.role) && m.role !== "owner" && m.email !== email ? (
                        <form method="post" action={`/api/app/${slug}/member`} style={{ display: "inline" }}>
                          <input type="hidden" name="from" value="dash" maxLength={ADMIN_LIMITS.email} />
                          <input type="hidden" name="op" value="remove" maxLength={ADMIN_LIMITS.email} />
                          <input type="hidden" name="email" value={m.email} maxLength={ADMIN_LIMITS.email} />
                          <button className="btn sm" style={{ color: "var(--bad-fg)" }}>Remove</button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {can.invite ? (
          <form method="post" action={`/api/app/${slug}/member`} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 12 }}>
            <input type="hidden" name="from" value="dash" maxLength={ADMIN_LIMITS.email} />
            <input type="hidden" name="op" value="invite" maxLength={ADMIN_LIMITS.email} />
            <input type="hidden" name="scope" value="client" maxLength={ADMIN_LIMITS.email} />
            <input className="field" name="first" required placeholder="First name" aria-label="First name" maxLength={NAME_PART_MAX} style={{ flex: "1 1 130px" }} autoComplete="off" />
            <input className="field" name="last" placeholder="Last name (optional)" aria-label="Last name, optional" maxLength={NAME_PART_MAX} style={{ flex: "1 1 150px" }} autoComplete="off" />
            <input className="field" type="email" name="email" required placeholder="name@company.com" aria-label="Email address to invite" maxLength={ADMIN_LIMITS.email} style={{ flex: "1 1 240px" }} autoFocus={!!why} />
            <select className="field" name="role" defaultValue="editor" aria-label="Role">
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            <button className="btn primary">Invite</button>
          </form>
        ) : null}
      </div>
      {/* 16 Nov 2026: Connections - Search Console by signing in with Google. Bing stays on Integrations. */}
      <div id="connections" style={{ margin: "0 0 16px" }}>
        <h2 style={{ fontSize: 16, margin: "0 0 10px" }}>Connections</h2>
        <div className="dash-grid k2">
          <GoogleConnect slug={slug} domain={raw.client.domain} conn={raw.connections.find((c) => c.provider === "gsc") ?? null} canWrite={!readOnly && ws.canWrite} demo={demo && !viewAs} staff={!!viewAs} />
        </div>
        <p className="faint" style={{ fontSize: 12.5, margin: "8px 0 0" }}>Bing Webmaster Tools is under <Link href={`${base}/${slug}/integrations`}>Integrations</Link>.</p>
      </div>
      <div className="dash-card" id="email">
        <h2>Email</h2>
        <p className="intro">We email the address you sign in with: a sign-in link when you ask for one, and service emails about this dashboard. The Monday summary, “This week”, can be switched off from the link at the bottom of any one of them.</p>
      </div>
      <div className="dash-card" id="plan">
        <h2>Plan</h2>
        <p className="intro">This site is on <TierName tier={raw.client.tier} />. Billing, invoices, tracking packs and switching plan are on the Plan page.</p>
        <Link className="btn" href={`${base}/${slug}/plan`} style={{ marginTop: 10 }}>Open Plan</Link>
      </div>
    </>
  );
}
