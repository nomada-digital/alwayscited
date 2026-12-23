"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { PROOF_LIMITS } from "@/config/contact";
import { MADE_BY, MADE_BY_LABEL, type OnSiteRow, SITE_MODES, THEMES, THEME_LABEL } from "@/lib/proof/content";
import { CHECKS, type ActionRow, type Check, type ItemRow, type SectorRow, type SectorRec, STATUS_LABEL, corrected, effective, ownPage, sectorAccepted, wording, type Audience } from "@/lib/proof/rules";

/**
 * The agency's edit controls for the proof section. Rendered only on the hub's view-as page (the server decides: the
 * customer view and demo links never get this component, and the route behind it checks the staff view token again).
 * A corrected tick is stored beside the audit's own value; an action is archived, never removed.
 */
function useSend(slug: string, base: string) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const token = base.split("/")[2] ?? "";
  const send = async (body: Record<string, unknown>) => {
    setMsg("Saving");
    try {
      const r = await fetch("/api/dash/proof", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, slug, ...body }) });
      const j = (await r.json()) as { ok: boolean; message?: string };
      setMsg(j.ok ? "Saved" : (j.message ?? "Not saved"));
      if (j.ok) router.refresh();
    } catch {
      setMsg("Not saved");
    }
  };
  return { send, msg };
}

export function ItemEdit({ item, slug, base, audience }: { item: ItemRow; slug: string; base: string; audience: Audience }) {
  const { send, msg } = useSend(slug, base);
  const [note, setNote] = useState(item.internal_note ?? "");
  const w = wording(audience);
  const rows: { key: Check | "own_page"; label: string }[] = [...CHECKS.map((c) => ({ key: c, label: w.checks[c] })), { key: "own_page", label: "Has its own page" }];
  return (
    <details style={{ marginTop: 8 }} data-agency-only>
      <summary style={{ cursor: "pointer", fontSize: 12.5 }}>Agency: correct a tick or add a note</summary>
      <div style={{ display: "grid", gap: 6, margin: "8px 0" }}>
        {rows.map(({ key, label }) => {
          const auto = key === "own_page" ? item.own_page : item[key];
          const fixed = key === "own_page" ? typeof item.override?.own_page === "boolean" : corrected(item, key);
          const now = key === "own_page" ? ownPage(item) : effective(item, key);
          return (
            <label key={key} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, flexWrap: "wrap" }}>
              <span style={{ minWidth: 200 }}>{label}</span>
              <select value={fixed ? String(now) : "auto"} onChange={(e) => send({ op: "tick", id: item.id, check: key, value: e.target.value === "auto" ? null : e.target.value === "true" })}>
                <option value="auto">Auto ({auto ? "yes" : "no"})</option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            </label>
          );
        })}
        <label style={{ fontSize: 13 }}>Internal note (never shown to the customer)
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={PROOF_LIMITS.note} style={{ display: "block", width: "100%", marginTop: 4 }} />
        </label>
        <div><button className="btn sm" onClick={() => send({ op: "item_note", id: item.id, note })}>Save note</button> <span className="faint" style={{ fontSize: 12 }}>{msg}</span></div>
      </div>
    </details>
  );
}

export function ActionEdit({ action, slug, base, defaultMonth }: { action: ActionRow | null; slug: string; base: string; defaultMonth: string }) {
  const { send, msg } = useSend(slug, base);
  const [f, setF] = useState({
    title: action?.title ?? "", detail: action?.detail ?? "", status: action?.status ?? "planned", month: action?.month ?? defaultMonth, needs_client: action?.needs_client ?? false, internal_note: action?.internal_note ?? "",
    theme: action?.theme ?? "", prompt: action?.prompt ?? "", held: action?.held ?? false, hold_reason: action?.hold_reason ?? "",
  });
  const set = (k: keyof typeof f, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));
  return (
    <details style={{ marginTop: 8 }} data-agency-only>
      <summary style={{ cursor: "pointer", fontSize: 12.5 }}>{action ? "Agency: edit this suggestion" : "Agency: add a suggestion"}</summary>
      <div style={{ display: "grid", gap: 6, margin: "8px 0", maxWidth: 560 }}>
        <input value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="Title" maxLength={PROOF_LIMITS.title} />
        <textarea value={f.detail} onChange={(e) => set("detail", e.target.value)} placeholder="Detail the customer sees" rows={2} maxLength={PROOF_LIMITS.detail} />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select value={f.status} onChange={(e) => set("status", e.target.value)}>{(Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
          <input type="date" maxLength={PROOF_LIMITS.month} value={f.month} onChange={(e) => set("month", `${e.target.value.slice(0, 7)}-01`)} aria-label="Month" />
          <label style={{ fontSize: 13 }}><input type="checkbox" maxLength={PROOF_LIMITS.month} checked={f.needs_client} onChange={(e) => set("needs_client", e.target.checked)} /> Needs the customer</label>
        </div>
        <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>Theme
          <select value={f.theme} onChange={(e) => set("theme", e.target.value)}>
            <option value="">No label</option>
            {THEMES.map((t) => <option key={t} value={t}>{THEME_LABEL[t]}</option>)}
          </select>
        </label>
        <textarea value={f.prompt} onChange={(e) => set("prompt", e.target.value)} placeholder="Example prompt (shown where the customer uses Claude)" rows={3} maxLength={PROOF_LIMITS.prompt} />
        <label style={{ fontSize: 13 }}><input type="checkbox" maxLength={PROOF_LIMITS.month} checked={f.held} onChange={(e) => set("held", e.target.checked)} /> Held (not shown to the customer)</label>
        {f.held ? <input value={f.hold_reason} onChange={(e) => set("hold_reason", e.target.value)} placeholder="Why it is held (staff only)" maxLength={PROOF_LIMITS.reason} /> : null}
        <textarea value={f.internal_note} onChange={(e) => set("internal_note", e.target.value)} placeholder="Internal note (never shown to the customer)" rows={2} maxLength={PROOF_LIMITS.note} />
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn sm primary" onClick={() => send({ op: action ? "action_update" : "action_add", id: action?.id, ...f })}>{action ? "Save" : "Add"}</button>
          {action ? <button className="btn sm" onClick={() => send({ op: "action_archive", id: action.id })}>Archive</button> : null}
          <span className="faint" style={{ fontSize: 12 }}>{msg}</span>
        </div>
      </div>
    </details>
  );
}

/** The agency's controls on one sector suggestion: accept it (a planned action for next month), correct the recommendation, keep a note. */
export function SectorEdit({ row, slug, base, canAccept }: { row: SectorRow; slug: string; base: string; canAccept: boolean }) {
  const { send, msg } = useSend(slug, base);
  const [note, setNote] = useState(row.internal_note ?? "");
  const fixed = row.override?.recommendation as SectorRec | undefined;
  return (
    <details style={{ marginTop: 8 }} data-agency-only>
      <summary style={{ cursor: "pointer", fontSize: 12.5 }}>Agency: accept, correct or add a note</summary>
      <div style={{ display: "grid", gap: 6, margin: "8px 0", maxWidth: 560 }}>
        <div>
          {sectorAccepted(row)
            ? <span className="pill good">Accepted: a planned action exists for next month</span>
            : canAccept
              ? <button className="btn sm primary" onClick={() => send({ op: "sector_accept", id: row.id })}>Accept: plan it for next month</button>
              : <span className="faint" style={{ fontSize: 12.5 }}>The customer is on a tracking plan, so there is no plan to add an action to.</span>}
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, flexWrap: "wrap" }}>
          <span style={{ minWidth: 200 }}>Recommendation</span>
          <select value={fixed ?? "auto"} onChange={(e) => send({ op: "sector_rec", id: row.id, value: e.target.value === "auto" ? null : e.target.value })}>
            <option value="auto">Auto ({row.recommendation.replace("_", " ")})</option>
            <option value="new_page">Add a page</option>
            <option value="say_clearly">Say it more clearly</option>
            <option value="link_existing">Link to the existing page</option>
          </select>
        </label>
        <label style={{ fontSize: 13 }}>Internal note (never shown to the customer)
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={PROOF_LIMITS.note} style={{ display: "block", width: "100%", marginTop: 4 }} />
        </label>
        <div><button className="btn sm" onClick={() => send({ op: "sector_note", id: row.id, note })}>Save note</button> <span className="faint" style={{ fontSize: 12 }}>{msg}</span></div>
      </div>
    </details>
  );
}

/** What a staff member can do to one suggestion in one press: release a hold, confirm it is done, hand it back to the checker. */
export function SuggestionActions({ action, slug, base }: { action: ActionRow; slug: string; base: string }) {
  const { send, msg } = useSend(slug, base);
  const confirm = action.check_state?.result === "looks_done" && action.status !== "done";
  if (!action.held && !confirm && !action.status_set_by) return null;
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8 }} data-agency-only>
      {action.held ? <button className="btn sm primary" onClick={() => send({ op: "action_release", id: action.id })}>Release to the customer</button> : null}
      {confirm ? <button className="btn sm primary" onClick={() => send({ op: "action_confirm_done", id: action.id })}>Confirm it is done</button> : null}
      {action.status_set_by ? <button className="btn sm ghost" onClick={() => send({ op: "action_checker", id: action.id })}>Let the checker set the status again</button> : null}
      <span className="faint" style={{ fontSize: 12 }}>{msg}</span>
    </div>
  );
}

/** Who makes the change for this customer. Staff only, in view-as. */
export function OnSiteEdit({ row, slug, base }: { row: OnSiteRow; slug: string; base: string }) {
  const { send, msg } = useSend(slug, base);
  const [f, setF] = useState(row);
  return (
    <details style={{ marginTop: 8 }} data-agency-only>
      <summary style={{ cursor: "pointer", fontSize: 12.5 }}>Agency: who makes the changes</summary>
      <div style={{ display: "grid", gap: 6, margin: "8px 0", maxWidth: 560, fontSize: 13 }}>
        <select value={f.made_by} onChange={(e) => setF({ ...f, made_by: e.target.value as OnSiteRow["made_by"] })} aria-label="Who makes the changes">
          {MADE_BY.map((m) => <option key={m} value={m}>{MADE_BY_LABEL[m]}</option>)}
        </select>
        <label><input type="checkbox" maxLength={PROOF_LIMITS.month} checked={f.confirmed} onChange={(e) => setF({ ...f, confirmed: e.target.checked })} /> Confirmed with them</label>
        <label><input type="checkbox" maxLength={PROOF_LIMITS.month} checked={f.uses_claude} onChange={(e) => setF({ ...f, uses_claude: e.target.checked })} /> They use Claude (show the example prompts)</label>
        <select value={f.site_mode} onChange={(e) => setF({ ...f, site_mode: e.target.value as OnSiteRow["site_mode"] })} aria-label="Site">
          {SITE_MODES.map((m) => <option key={m} value={m}>{m === "live" ? "Change the site they have now" : "Waiting for their new site"}</option>)}
        </select>
        <div><button className="btn sm" onClick={() => send({ op: "onsite_set", ...f })}>Save</button> <span className="faint" style={{ fontSize: 12 }}>{msg}</span></div>
      </div>
    </details>
  );
}
