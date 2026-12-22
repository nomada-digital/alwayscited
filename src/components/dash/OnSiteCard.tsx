import Link from "next/link";

import TierName from "@/components/TierName";
import { type OnSiteBy, onSiteCopy } from "@/config/onsite";
import { type Audience, type ProofView, LEVEL_LABEL, checkTotals, sectorSummary, summary, wording, CHECKS } from "@/lib/proof/rules";

import { PlanBadge } from "./ProofSection";

const PILL = { strong: "pill good", some_gaps: "pill warn", big_gaps: "pill bad" } as const;
const monthName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/**
 * The on-site opportunity (Danny, 20 Dec 2026: "For alwayscited it needs to exist somewhere as an on-site opportunity"):
 * on the Your plan pages, beside the on-site deliverable and Work completed. The score line, the four checks and this
 * month's actions, with the way into the full /proof page. A tracking plan sees the same card as an opportunity, with the
 * plan page's existing upgrade wording and no new price; the actions are the paid plan's, so they are not listed.
 * Renders nothing before the first audit (the page then has nothing to say about it).
 */
export default function OnSiteCard({ view, a, by, paid, today, proofHref, plansHref }: { view: ProofView; a: Audience; by: OnSiteBy; paid: boolean; today: string; proofHref: string; plansHref: string }) {
  if (!view.audit) return null;
  const s = summary(view, a);
  const w = wording(a);
  const c = onSiteCopy(by);
  const totals = checkTotals(view.items);
  const thisMonth = `${today.slice(0, 7)}-01`;
  const actions = view.actions.filter((x) => x.month === thisMonth);
  const sectorLine = sectorSummary(view.sectors, a);
  const shown = actions.length ? actions : view.actions.filter((x) => x.month === view.actions[0]?.month);
  return (
    <section className="dash-card" id="on-site" aria-label="On-site opportunity" data-on-site-card>
      <div className="dash-card-head">
        <div>
          <div className="dash-micro">On-site opportunity</div>
          <h2 style={{ marginTop: 6 }}>How well do you articulate your experience?</h2>
          <p style={{ margin: "6px 0 0" }}>{paid ? <PlanBadge by={by} /> : <span className="pill">Opportunity · part of the <TierName tier="cited" /> plan</span>}</p>
        </div>
        <Link className="btn" href={proofHref}>See everything we found</Link>
      </div>
      <p style={{ margin: "10px 0 0", fontSize: 15 }}>
        {s.total ? <><b>{s.pass} of {s.total}</b> pieces of proof pass all four checks </> : <>No {w.proof} found on your site yet </>}
        <span className={PILL[s.level]}>{LEVEL_LABEL[s.level]}</span>
      </p>
      {s.strength ? <p className="muted" style={{ margin: "6px 0 0", fontSize: 13.5 }}>Working: {s.strength}</p> : null}
      {sectorLine ? <p style={{ margin: "6px 0 0", fontSize: 13.5 }} data-on-site-sectors><Link href={`${proofHref}#sectors`}>{sectorLine}</Link></p> : null}
      {s.total ? (
        <div className="dash-grid k4" style={{ marginTop: 12, gap: 10 }}>
          {CHECKS.map((k) => (
            <div key={k} style={{ background: "var(--chip)", borderRadius: 12, padding: "10px 12px" }}>
              <div className="num" style={{ fontSize: 18, fontWeight: 700 }}>{totals[k]} <span className="muted" style={{ fontSize: 13, fontWeight: 500 }}>of {s.total}</span></div>
              <div style={{ fontSize: 12.5 }}>{w.checks[k]}</div>
            </div>
          ))}
        </div>
      ) : null}
      {paid ? (
        <div style={{ marginTop: 14 }}>
          <h3 className="dash-micro" style={{ margin: "0 0 6px" }}>{shown.length ? `${c.listHeading}: ${monthName(shown[0]!.month)}` : c.listHeading}</h3>
          {c.note ? <p className="muted" style={{ margin: "0 0 8px", fontSize: 13.5 }}>{c.note}</p> : null}
          {shown.length ? (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {shown.map((x) => (
                <li key={x.id} style={{ borderTop: "1px solid var(--wash-line)", padding: "9px 0", display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }} data-on-site-action>
                  <span className={x.status === "done" ? "pill good" : x.status === "with_you" ? "pill warn" : "pill accent"}>{c.status[x.status]}</span>
                  <span style={{ fontWeight: 600, flex: "1 1 260px" }}>{x.title}</span>
                </li>
              ))}
            </ul>
          ) : <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>{c.empty}</p>}
        </div>
      ) : (
        <p style={{ margin: "14px 0 0" }}>{c.upsell} <TierName tier="cited" /> plan. <Link href={plansHref}>See your plan options</Link></p>
      )}
    </section>
  );
}
