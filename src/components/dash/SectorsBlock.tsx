import Link from "next/link";

import TierName from "@/components/TierName";
import { type Audience, type ItemRow, type ProofView, type SectorRow, SECTOR_STRONG_PROOF, finalRecommendation, isStrong, linkingPlan, proofWord, nextMonthStart, sectorAccepted, sectorHeadline, sectorWording, sortSectors, volumeLabel, volumeSourceLine } from "@/lib/proof/rules";

import { SectorEdit } from "./ProofEdit";

const where = (u: string) => { try { const x = new URL(u); return `${x.host.replace(/^www\./, "")}${x.pathname === "/" ? "" : x.pathname}`; } catch { return u; } };
const monthName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const REC_PILL = { new_page: "pill accent", link_existing: "pill good", say_clearly: "pill warn" } as const;

/**
 * The fifth block of the experience section (Danny, 20 Dec 2026): "Sectors your work proves but your site doesn't say".
 * Per sector (B2C: customer type or use): the proof behind it, whether the site already says it, the best "[service] for
 * [sector]" search with its monthly volume (only a phrase that passed the meaning check, sector-meaning.ts; a sector with
 * none shows its recommendation alone), the recommendation by the rule in rules.ts, and the
 * one-line linking plan. A tracking plan sees it as an opportunity with the plan page's upgrade wording. The agency's
 * accept and notes render only behind `staff`.
 */
export default function SectorsBlock({ view, a, slug, base, staff, tierCited }: { view: ProofView; a: Audience; slug: string; base: string; staff: boolean; tierCited: boolean }) {
  const w = sectorWording(a);
  const rows = sortSectors(view.sectors);
  const items = new Map<string, ItemRow>(view.items.map((i) => [i.id, i]));
  return (
    <section className="dash-card" id="sectors" aria-label={w.heading} style={{ marginTop: 16 }} data-sectors>
      <h2>{w.heading}</h2>
      <p className="intro">{w.intro}</p>
      {rows.length ? (
        <>
          {rows.map((r) => <Sector key={r.id} r={r} a={a} items={items} slug={slug} base={base} staff={staff} tierCited={tierCited} />)}
          <p className="muted" style={{ fontSize: 13, margin: "12px 0 0" }} data-sectors-note>{w.swap}</p>
        </>
      ) : <p className="muted" style={{ margin: "10px 0 0" }}>{w.empty}</p>}
      {!tierCited && rows.length ? <p style={{ margin: "10px 0 0" }}>Building these pages is part of the <TierName tier="cited" /> plan. <Link href={`${base}/${slug}/plan`}>See your plan options</Link></p> : null}
    </section>
  );
}

function Sector({ r, a, items, slug, base, staff, tierCited }: { r: SectorRow; a: Audience; items: Map<string, ItemRow>; slug: string; base: string; staff: boolean; tierCited: boolean }) {
  const w = sectorWording(a);
  const rec = finalRecommendation(r);
  const n = r.proof_item_ids.length;
  const found = r.proof_item_ids.map((id) => items.get(id)).filter((x): x is ItemRow => !!x);
  const strong = found.filter(isStrong).length;
  const src = volumeSourceLine(r.volume_source);
  const month = typeof r.override?.accepted_at === "string" ? nextMonthStart((r.override.accepted_at as string).slice(0, 10)) : null;
  return (
    <article style={{ borderTop: "1px solid var(--wash-line)", padding: "14px 0" }} data-sector={rec}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className={REC_PILL[rec]}>{w.label[rec]}</span>
        {rec === "new_page" ? <span className="pill">{n >= SECTOR_STRONG_PROOF && strong >= 1 ? w.strong : w.worth}</span> : null}
        {sectorAccepted(r) ? <span className="pill good" data-sector-planned>{w.planned}{month ? ` for ${monthName(month)}` : ""}</span> : null}
      </div>
      <div style={{ fontWeight: 700, marginTop: 6 }}>{r.sector}</div>
      {rec !== "say_clearly" ? <div style={{ marginTop: 2 }}>{sectorHeadline(r, a)}</div> : null}
      <ul className="muted" style={{ fontSize: 13.5, margin: "8px 0 0", paddingLeft: 18 }}>
        <li>{n} {proofWord(n, a)} {n === 1 ? "proves" : "prove"} it{strong ? `, ${strong} of them strong` : ""}.</li>
        <li>{r.claimed && r.claimed_url ? <>Your site already says it: <a href={r.claimed_url} target="_blank" rel="noopener noreferrer">{where(r.claimed_url)}</a></> : "Your site does not say it yet."}</li>
        {r.search_term && typeof r.volume === "number" && r.volume > 0 ? <li>Best search: &ldquo;{r.search_term}&rdquo; &middot; {volumeLabel(r.volume, r.detail?.market)}{src ? <span className="faint"> &middot; {src}</span> : null}</li> : null}
      </ul>
      <p style={{ margin: "8px 0 0", fontSize: 13.5 }} data-sector-plan><b>Linking plan:</b> {linkingPlan(r, a)}</p>
      {found.length ? (
        <details style={{ marginTop: 8 }}>
          <summary style={{ cursor: "pointer", fontSize: 12.5 }}>The {proofWord(found.length, a)} behind this</summary>
          <ul className="muted" style={{ fontSize: 12.5, margin: "6px 0 0", paddingLeft: 18 }}>
            {found.map((i) => <li key={i.id}>{[i.title, [i.person, i.role, i.organisation].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || "Untitled"}{i.url ? <> (<a href={i.url} target="_blank" rel="noopener noreferrer">{where(i.url)}</a>)</> : null}</li>)}
          </ul>
        </details>
      ) : null}
      {staff && r.internal_note ? <div className="banner warn" style={{ marginTop: 8, fontSize: 12.5 }}><span><b>Internal note:</b> {r.internal_note}</span></div> : null}
      {staff ? <SectorEdit row={r} slug={slug} base={base} canAccept={tierCited} /> : null}
    </article>
  );
}
