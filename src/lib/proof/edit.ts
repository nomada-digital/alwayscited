import "server-only";

import { PROOF_LIMITS } from "@/config/contact";
import { audit } from "@/lib/agency/edit";
import { logProofWork } from "@/lib/dash/work";
import { supabaseAdmin } from "@/lib/supabase/admin";

import { CHECKS, type ActionStatus, type SectorRow, audienceOf, nextMonthStart, sectorAccepted, sectorAction } from "./rules";

/**
 * The agency's edits to the proof section (Danny, 20 Dec 2026), made from the hub's view-as page by the staff member who
 * opened it (route /api/dash/proof checks the view token). Every write is one agency_edits line with the value before
 * and after, and nothing is deleted: a corrected tick is stored in `override` beside the audit's own value, an action is
 * archived, never removed, and an audit run is never rewritten.
 */
export type Done = { ok: true } | { ok: false; message: string };
const UUID = /^[0-9a-f-]{36}$/;
const STATUSES: ActionStatus[] = ["planned", "in_progress", "with_you", "done"];
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export async function proofEdit(clientId: string, by: string, b: Record<string, unknown>): Promise<Done> {
  const db = supabaseAdmin();
  const op = typeof b.op === "string" ? b.op : "";
  const id = typeof b.id === "string" && UUID.test(b.id) ? b.id : "";
  switch (op) {
    case "tick": {
      const check = String(b.check);
      const allowed = [...CHECKS, "own_page"];
      if (!id || !allowed.includes(check) || !(b.value === null || typeof b.value === "boolean")) return { ok: false, message: "bad tick" };
      const { data, error } = await db.from("proof_items").select("override").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (error || !data) return { ok: false, message: "item not found" };
      const before = (data.override ?? {}) as Record<string, unknown>;
      const after = { ...before };
      if (b.value === null) delete after[check]; else after[check] = b.value;
      const { error: e2 } = await db.from("proof_items").update({ override: after }).eq("id", id).eq("client_domain_id", clientId);
      if (e2) return { ok: false, message: e2.message };
      await audit(db, clientId, by, "proof_tick", id, before, after);
      return { ok: true };
    }
    case "item_note": {
      if (!id) return { ok: false, message: "bad item" };
      const note = text(b.note, PROOF_LIMITS.note);
      const { data, error: e0 } = await db.from("proof_items").select("internal_note").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (e0) return { ok: false, message: e0.message };
      const { error } = await db.from("proof_items").update({ internal_note: note }).eq("id", id).eq("client_domain_id", clientId);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_item_note", id, data?.internal_note ?? null, note);
      return { ok: true };
    }
    case "action_add":
    case "action_update": {
      const title = text(b.title, PROOF_LIMITS.title);
      const status = String(b.status ?? "planned") as ActionStatus;
      const month = typeof b.month === "string" && b.month.length <= PROOF_LIMITS.month && /^\d{4}-\d{2}-01$/.test(b.month) ? b.month : null;
      if (!title || title.length < 3 || !STATUSES.includes(status) || !month) return { ok: false, message: "title, month (first of the month) and a valid status are needed" };
      const row = { title, detail: text(b.detail, PROOF_LIMITS.detail), status, month, needs_client: b.needs_client === true, internal_note: text(b.internal_note, PROOF_LIMITS.note) };
      if (op === "action_add") {
        const { count, error: e1 } = await db.from("proof_actions").select("id", { count: "exact", head: true }).eq("client_domain_id", clientId).eq("month", month).is("archived_at", null);
        if (e1) return { ok: false, message: e1.message };
        if ((count ?? 0) >= 5) return { ok: false, message: "five actions a month is the most this section shows" };
        const { error } = await db.from("proof_actions").insert({ ...row, client_domain_id: clientId, created_by: by });
        if (error) return { ok: false, message: error.message };
        await audit(db, clientId, by, "proof_action_add", null, null, row);
        if (status === "done") await logProofWork(clientId, by, title, row.detail);
        return { ok: true };
      }
      if (!id) return { ok: false, message: "bad action" };
      const { data: old, error: e3 } = await db.from("proof_actions").select("title, detail, status, month, needs_client, internal_note").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (e3) return { ok: false, message: e3.message };
      if (!old) return { ok: false, message: "action not found" };
      const { error } = await db.from("proof_actions").update(row).eq("id", id).eq("client_domain_id", clientId);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_action_update", id, old, row);
      if (status === "done" && old.status !== "done") await logProofWork(clientId, by, title, row.detail);
      return { ok: true };
    }
    case "sector_note": {
      if (!id) return { ok: false, message: "bad sector" };
      const note = text(b.note, PROOF_LIMITS.note);
      const { data, error: e0 } = await db.from("proof_sectors").select("internal_note").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (e0 || !data) return { ok: false, message: e0?.message ?? "sector not found" };
      const { error } = await db.from("proof_sectors").update({ internal_note: note }).eq("id", id).eq("client_domain_id", clientId);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_sector_note", id, data.internal_note ?? null, note);
      return { ok: true };
    }
    case "sector_rec": {
      // The agency's correction of a recommendation: stored in override beside the audit's own value, which stays.
      const value = b.value === null ? null : String(b.value);
      if (!id || !(value === null || value === "new_page" || value === "say_clearly" || value === "link_existing")) return { ok: false, message: "bad sector" };
      const { data, error: e0 } = await db.from("proof_sectors").select("override").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (e0 || !data) return { ok: false, message: e0?.message ?? "sector not found" };
      const before = (data.override ?? {}) as Record<string, unknown>;
      const after = { ...before };
      if (value === null) delete after.recommendation; else after.recommendation = value;
      const { error } = await db.from("proof_sectors").update({ override: after }).eq("id", id).eq("client_domain_id", clientId);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_sector_rec", id, before, after);
      return { ok: true };
    }
    case "sector_accept": {
      // Accepting a suggestion makes one planned action for next month (title and linking plan from the rules), once.
      if (!id) return { ok: false, message: "bad sector" };
      const { data: row, error: e0 } = await db.from("proof_sectors").select("id, sector, proof_item_ids, search_term, recommendation, override, detail").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (e0 || !row) return { ok: false, message: e0?.message ?? "sector not found" };
      const sector = row as unknown as SectorRow;
      if (sectorAccepted(sector)) return { ok: false, message: "already accepted" };
      const { data: cd, error: eCd } = await db.from("client_domains").select("business_type").eq("id", clientId).maybeSingle();
      if (eCd) return { ok: false, message: eCd.message };
      const month = nextMonthStart(new Date().toISOString().slice(0, 10));
      const { count, error: e1 } = await db.from("proof_actions").select("id", { count: "exact", head: true }).eq("client_domain_id", clientId).eq("month", month).is("archived_at", null);
      if (e1) return { ok: false, message: e1.message };
      if ((count ?? 0) >= 5) return { ok: false, message: "five actions a month is the most this section shows" };
      const planned = sectorAction(sector, audienceOf((cd as { business_type?: string | null } | null)?.business_type));
      const { data: made, error: e2 } = await db.from("proof_actions").insert({ ...planned, status: "planned", month, needs_client: false, created_by: by, client_domain_id: clientId }).select("id").single();
      if (e2 || !made) return { ok: false, message: e2?.message ?? "action not created" };
      const after = { ...(sector.override ?? {}), action_id: made.id, accepted_at: new Date().toISOString(), accepted_by: by };
      const { error: e3 } = await db.from("proof_sectors").update({ override: after }).eq("id", id).eq("client_domain_id", clientId);
      if (e3) {
        await db.from("proof_actions").update({ archived_at: new Date().toISOString() }).eq("id", made.id as string); // archived, never deleted
        return { ok: false, message: e3.message };
      }
      await audit(db, clientId, by, "proof_sector_accept", id, sector.override ?? {}, { ...after, month, title: planned.title });
      return { ok: true };
    }
    case "action_archive": {
      if (!id) return { ok: false, message: "bad action" };
      const { error } = await db.from("proof_actions").update({ archived_at: new Date().toISOString() }).eq("id", id).eq("client_domain_id", clientId).is("archived_at", null);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_action_archive", id, null, { archived: true });
      return { ok: true };
    }
    default:
      return { ok: false, message: "unknown edit" };
  }
}
