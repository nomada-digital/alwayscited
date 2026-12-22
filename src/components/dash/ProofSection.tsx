import Link from "next/link";

import TierName from "@/components/TierName";
import { actionFor } from "@/config/client-actions";
import { type OnSiteBy, onSiteCopy } from "@/config/onsite";
import { CHECKS, type Audience, type ItemRow, type ProofView, checkTotals, effective, ownPage, passCount, passesAll, score, LEVEL_LABEL, sortGaps, strengths, wording } from "@/lib/proof/rules";

import CopyBrief from "./CopyBrief";
import { fullDay } from "./Figures";
import { ActionEdit, ItemEdit } from "./ProofEdit";
import SectorsBlock from "./SectorsBlock";

const monthName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const where = (u: string) => { try { const x = new URL(u); return `${x.host.replace(/^www\./, "")}${x.pathname === "/" ? "" : x.pathname}`; } catch { return u; } };
const LEVEL_PILL = { strong: "pill good", some_gaps: "pill warn", big_gaps: "pill bad" } as const;
const KIND = { case_study: "Case study", testimonial: "Testimonial", review: "Review" } as const;

/** The badge that says this is part of the on-site work in the alwayscited plan (Danny, 20 Dec 2026: "make it obvious"). */
export function PlanBadge({ by }: { by: OnSiteBy }) {
  return (
    <span className="pill accent" style={{ fontSize: 12.5, padding: "4px 12px" }} data-proof-badge>
      Part of your <TierName tier="cited" /> plan · {onSiteCopy(by).badge}
    </span>
  );
}

function Checks({ item, a }: { item: ItemRow; a: Audience }) {
  const w = wording(a);
  return (
    <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "flex", flexWrap: "wrap", gap: 6 }} aria-label="The four checks">
      {CHECKS.map((c) => {
        const ok = effective(item, c);
        return <li key={c} className={ok ? "pill good" : "pill warn"} title={w.hint[c]}><span aria-hidden>{ok ? "✓" : "✗"}</span> {w.checks[c]}<span className="sr-only">{ok ? ": yes" : ": no"}</span></li>;
      })}
    </ul>
  );
}

export default function ProofSection({ view, a, by, tier, base, slug, staff, tierCited, today, defaultMonth }: { view: ProofView; a: Audience; by: OnSiteBy; tier: string; base: string; slug: string; staff: boolean; tierCited: boolean; today: string; defaultMonth: string }) {
  const w = wording(a);
  const c = onSiteCopy(by);
  const items = view.items;
  const s = score(items);
  const str = strengths(items, view.gaps, a);
  const totals = checkTotals(items);
  const gaps = sortGaps(view.gaps);
  const zero = gaps.filter((g) => g.proof_count === 0);
  void tier; void today;
  if (!view.audit) {
    return (
      <div className="dash-card empty" data-proof-empty>
        <b>We have not read your site for this yet</b>
        We read your site for {w.proof} and testimonials {c.notRead}, and will show what we find here.
      </div>
    );
  }
  return (
    <>
      <div className="dash-card" data-proof-score>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <h2 style={{ margin: 0 }}>{items.length ? <>{s.pass} of {s.total} pieces of proof pass all four checks</> : <>No {w.proof} found on your site yet</>}</h2>
          <span className={LEVEL_PILL[s.level]}>{LEVEL_LABEL[s.level]}</span>
        </div>
        {str.length ? (
          <>
            <p className="intro" style={{ marginTop: 10 }}><b>What is already working</b></p>
            <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13.5 }}>{str.map((t) => <li key={t}>{t}</li>)}</ul>
          </>
        ) : null}
        {items.length ? (
          <div className="dash-grid k4" style={{ marginTop: 14, gap: 10 }}>
            {CHECKS.map((k) => (
              <div key={k} style={{ background: "var(--chip)", borderRadius: 12, padding: "10px 12px" }}>
                <div className="num" style={{ fontSize: 20, fontWeight: 700 }}>{totals[k]} <span className="muted" style={{ fontSize: 13, fontWeight: 500 }}>of {items.length}</span></div>
                <div style={{ fontSize: 12.5 }}>{w.checks[k]}</div>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <section className="dash-card" id="found" aria-label="Proof found on your site" style={{ marginTop: 16 }}>
        <h2>Proof found on your site</h2>
        <p className="intro">Each {w.proofOne} we found, with the four checks AI tools look for. A page of its own matters too: without a URL of its own there is nothing for AI to cite.</p>
        {items.length ? items.map((i) => {
          const who = [i.person, i.role, i.organisation].filter(Boolean).join(", ");
          const evid = Object.entries(i.evidence ?? {}).filter(([, v]) => typeof v === "string") as [string, string][];
          return (
            <article key={i.id} style={{ borderTop: "1px solid var(--wash-line)", padding: "14px 0" }} data-proof-item>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span className="pill">{KIND[i.kind]}</span>
                {ownPage(i) ? <span className="pill good">Has its own page</span> : <span className="pill warn">No page of its own</span>}
                {passesAll(i) ? <span className="pill good">All four pass</span> : <span className="pill">{passCount(i)} of 4 pass</span>}
              </div>
              {i.title ? <div style={{ fontWeight: 700, marginTop: 6 }}>{i.title}</div> : null}
              {i.quote ? <p style={{ margin: "6px 0 0", fontSize: 14 }}>&ldquo;{i.quote.length > 220 ? `${i.quote.slice(0, 217)}...` : i.quote}&rdquo;</p> : null}
              <div className="sub" style={{ marginTop: 4 }}>{who || "No named person on the page"}</div>
              {i.url ? <div className="sub" style={{ overflowWrap: "anywhere" }}>Found on <a href={i.url} target="_blank" rel="noopener noreferrer">{where(i.url)}</a></div> : null}
              <Checks item={i} a={a} />
              {evid.length ? (
                <details style={{ marginTop: 8 }}>
                  <summary style={{ cursor: "pointer", fontSize: 12.5 }}>What we read on the page</summary>
                  <ul className="muted" style={{ fontSize: 12.5, margin: "6px 0 0", paddingLeft: 18 }}>
                    {evid.map(([k, v]) => <li key={k}><b>{w.checks[k as keyof typeof w.checks] ?? k}:</b> {v}</li>)}
                  </ul>
                </details>
              ) : null}
              {staff && i.internal_note ? <div className="banner warn" style={{ marginTop: 8, fontSize: 12.5 }}><span><b>Internal note:</b> {i.internal_note}</span></div> : null}
              {staff ? <ItemEdit item={i} slug={slug} base={base} audience={a} /> : null}
            </article>
          );
        }) : <p className="muted" style={{ margin: "10px 0 0" }}>We did not find a {w.proofOne} we could read on your site. {c.noProof}</p>}
      </section>

      <section className="dash-card" id="gaps" aria-label="Services and sectors with no proof" style={{ marginTop: 16 }}>
        <h2>Services and sectors with no proof</h2>
        <p className="intro">Everything your site says you sell, and how many pieces of proof back it up.</p>
        {gaps.length ? (
          <div className="tbl-wrap" style={{ marginTop: 10 }}>
            <table className="tbl">
              <thead><tr><th>What you sell</th><th className="r">Proof on the site</th></tr></thead>
              <tbody>
                {gaps.map((g) => (
                  <tr key={g.id} style={g.proof_count === 0 ? { background: "var(--bad-bg)" } : undefined} data-gap={g.proof_count === 0 ? "zero" : "covered"}>
                    <td>
                      <b>{g.label}</b> <span className="pill" style={{ marginLeft: 4 }}>{g.kind === "sector" ? "Sector" : "Service"}</span>
                      {g.proof_count === 0 ? <div className="sub" style={{ whiteSpace: "normal" }}>You {g.kind === "sector" ? "serve" : "sell"} {g.label} but nothing on the site shows you&rsquo;ve done it.</div> : null}
                    </td>
                    <td className="r num">{g.proof_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted" style={{ margin: "10px 0 0" }}>We could not list your services and sectors from the pages we read.</p>}
        {zero.length ? <p className="muted" style={{ fontSize: 13, margin: "10px 0 0" }}>{zero.length} of {gaps.length} have no proof at all.</p> : null}
      </section>

      <SectorsBlock view={view} a={a} slug={slug} base={base} staff={staff} tierCited={tierCited} />

      <section className="dash-card" id="doing" aria-label={by === "us" ? "What we are doing about it this month" : c.heading} style={{ marginTop: 16 }}>
        <h2>{c.heading}</h2>
        {tierCited && c.note ? <p className="intro">{c.note}</p> : null}
        {tierCited ? (
          <>
            {view.actions.length ? (
              <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0 }}>
                {view.actions.map((x) => {
                  const brief = x.brief_id ? actionFor(slug, x.brief_id)?.brief : null;
                  return (
                    <li key={x.id} style={{ borderTop: "1px solid var(--wash-line)", padding: "12px 0" }} data-proof-action>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <span className={x.status === "done" ? "pill good" : x.status === "with_you" ? "pill warn" : "pill accent"}>{c.status[x.status]}</span>
                        <span className="faint" style={{ fontSize: 12 }}>{monthName(x.month)}</span>
                        {x.needs_client && x.status !== "with_you" ? <span className="pill warn">{c.needsClient}</span> : null}
                      </div>
                      <div style={{ fontWeight: 600, marginTop: 6 }}>{x.title}</div>
                      {x.detail ? <div className="muted" style={{ fontSize: 13.5, marginTop: 2 }}>{x.detail}</div> : null}
                      {brief ? <CopyBrief brief={brief} /> : null}
                      {staff && x.internal_note ? <div className="banner warn" style={{ marginTop: 8, fontSize: 12.5 }}><span><b>Internal note:</b> {x.internal_note}</span></div> : null}
                      {staff ? <ActionEdit action={x} slug={slug} base={base} defaultMonth={defaultMonth} /> : null}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="muted" style={{ margin: "10px 0 0" }}>{c.empty}</p>}
            {staff ? <ActionEdit action={null} slug={slug} base={base} defaultMonth={defaultMonth} /> : null}
          </>
        ) : (
          <p style={{ margin: "10px 0 0" }}>{c.upsell} <TierName tier="cited" /> plan. <Link href={`${base}/${slug}/plan`}>See your plan options</Link></p>
        )}
      </section>

      <p className="faint" style={{ fontSize: 12.5, marginTop: 14 }} data-proof-footer>
        We read your site on {fullDay(view.audit.run_at.slice(0, 10))}: {view.audit.pages_read} pages, starting from your sitemap, covering your homepage, service pages and any case study, testimonial or review pages.
      </p>
    </>
  );
}
