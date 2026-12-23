import { actionFor } from "@/config/client-actions";
import { onSiteCopy } from "@/config/onsite";
import { CONTENT_SECTION_NAME, MADE_BY_LABEL, REDESIGN_HEADING, THEME_LABEL, type OnSite, monthGroups, statusView } from "@/lib/proof/content";
import type { ActionRow } from "@/lib/proof/rules";

import CopyBrief from "./CopyBrief";
import { fullDay } from "./Figures";
import MonthPicker from "./MonthPicker";
import { ActionEdit, OnSiteEdit, SuggestionActions } from "./ProofEdit";

const RESULT = { done: "All found", partial: "Some of it found", none: "Not found yet", looks_done: "Looks done, please confirm" } as const;

/** What only staff read on a suggestion: the hold, the note, who set the status and what the last read found. */
function StaffNotes({ x }: { x: ActionRow }) {
  return (
    <>
      {x.held ? <div className="banner warn" style={{ marginTop: 8, fontSize: 12.5 }}><span><b>Held, not shown to the customer.</b> {x.hold_reason}</span></div> : null}
      {x.internal_note ? <div className="banner warn" style={{ marginTop: 8, fontSize: 12.5 }}><span><b>Internal note:</b> {x.internal_note}</span></div> : null}
      {x.check_state ? (
        <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
          <b>Staff only, last read:</b> {x.check_state.result === "none" && x.check_state.evidence.length ? "Possible match, please look" : RESULT[x.check_state.result]}{x.status_set_by ? ` (status set by ${x.status_set_by})` : ""}
          {x.check_state.evidence.length ? (
            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
              {x.check_state.evidence.map((e, i) => <li key={i} style={{ overflowWrap: "anywhere" }}>{e.what}: <a href={e.url} target="_blank" rel="noopener noreferrer">{e.url}</a> &ldquo;{e.snippet}&rdquo;</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function Suggestion({ x, site, slug, base, staff, defaultMonth }: { x: ActionRow; site: OnSite; slug: string; base: string; staff: boolean; defaultMonth: string }) {
  const c = onSiteCopy(site.by);
  const s = statusView(x.status, site.redesign);
  // a config brief (client-actions.ts) still wins over a stored example prompt
  const brief = x.brief_id && !site.redesign ? actionFor(slug, x.brief_id)?.brief : null;
  return (
    <li style={{ borderTop: "1px solid var(--wash-line)", padding: "12px 0" }} data-proof-action data-held={x.held ? "1" : undefined}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className={s.pill}>{s.label}</span>
        {x.theme ? <span className="pill">{THEME_LABEL[x.theme]}</span> : null}
        {x.needs_client && x.status !== "with_you" && x.status !== "done" && !site.redesign ? <span className="pill warn">{c.needsClient}</span> : null}
        {staff && x.held ? <span className="pill bad">Held</span> : null}
      </div>
      <div style={{ fontWeight: 600, marginTop: 6 }}>{x.title}</div>
      {x.detail ? <div className="muted" style={{ fontSize: 13.5, marginTop: 2 }}>{x.detail}</div> : null}
      {x.checked_at ? <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>Last checked {fullDay(x.checked_at.slice(0, 10))}</div> : null}
      {brief ? <CopyBrief brief={brief} /> : x.prompt ? <CopyBrief brief={x.prompt} copyLabel="Copy the example prompt" readLabel="Read the prompt" /> : null}
      {staff ? <StaffNotes x={x} /> : null}
      {staff ? <SuggestionActions action={x} slug={slug} base={base} /> : null}
      {staff ? <ActionEdit action={x} slug={slug} base={base} defaultMonth={defaultMonth} /> : null}
    </li>
  );
}

/**
 * The monthly on-site suggestions (Danny, 23 Dec 2026), on Your plan and on /proof#doing. It stands on its own: a theme
 * with no experience audit behind it shows the same way. `view.actions` is already shaped for its reader (rules.ts
 * shapeProof), so a held row or a staff note is only here when `staff` is. A customer with nothing to show sees nothing.
 */
export default function ContentSection({ actions, site, slug, base, staff, today, id = "content" }: { actions: ActionRow[]; site: OnSite; slug: string; base: string; staff: boolean; today: string; id?: string }) {
  if (!actions.length && !staff) return null;
  const c = onSiteCopy(site.by);
  const { months, open } = monthGroups(actions, today);
  const now = `${today.slice(0, 7)}-01`;
  const heading = site.redesign ? REDESIGN_HEADING : CONTENT_SECTION_NAME;
  return (
    <section className="dash-card" id={id} aria-label={heading} style={{ marginTop: 16 }} data-content-section>
      {site.redesign ? <div className="dash-micro">{CONTENT_SECTION_NAME}</div> : null}
      <h2>{heading}</h2>
      <p className="intro">{open === now ? c.line : c.lineOther}</p>
      {staff && site.staff ? (
        <p className="muted" style={{ fontSize: 12.5, margin: "6px 0 0" }} data-agency-only>
          <b>Staff only:</b> {MADE_BY_LABEL[site.staff.made_by]} ({site.staff.confirmed ? "confirmed" : "not confirmed"}){site.staff.uses_claude ? ", uses Claude" : ""}
        </p>
      ) : null}
      {months.length ? (
        <MonthPicker
          open={open}
          months={months.map((m) => ({
            month: m.month,
            label: m.label,
            tag: m.tag,
            panel: (
              <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
                {m.items.map((x) => <Suggestion key={x.id} x={x} site={site} slug={slug} base={base} staff={staff} defaultMonth={now} />)}
              </ul>
            ),
          }))}
        />
      ) : <p className="muted" style={{ margin: "10px 0 0" }}>{c.empty}</p>}
      {staff && site.staff ? <OnSiteEdit row={site.staff} slug={slug} base={base} /> : null}
      {staff ? <ActionEdit action={null} slug={slug} base={base} defaultMonth={now} /> : null}
    </section>
  );
}
