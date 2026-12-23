import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/lib/supabase/admin";
import { clientsFor } from "@/lib/tracking/member";

import { dashEmail, viewAs } from "./access";
import { dashFixturePath } from "./fixture";
import { isSampleClient } from "./host";
import { absent } from "./load";
import { demoToken, viewToken } from "./page-data";
import { plainFileName, plainNote, plainTitle, workKindLabel } from "./work-text";

/**
 * Work completed (sg-35, 2 Nov 2026): the customer's work_items, newest first. The Nomada hub is the only writer
 * (alwayscited-admin work_sync, service role); the dashboard only reads, with the service role, scoped to the client
 * the page has already authorised. Every title and note passes the census in work-text.ts here, the one place
 * work_items is read, so no page can render one raw.
 *
 * The table is added by 2026-11-02_hub_keywords_and_work_items.sql; until it is applied the section is empty.
 */

export type WorkItem = {
  id: string;
  doneOn: string;
  title: string;
  kind: string;
  kindLabel: string;
  note: string | null;
  /** True when the row carries a file; the file opens only through the work route (workFileUrl). */
  hasFile: boolean;
  fileName: string | null;
};

type WorkRow = { id: string; done_on: string; title: string; kind: string; note: string | null; file_path: string | null; file_name: string | null };

export const WORK_LIMIT = 200;

/** Signed links live five minutes: long enough to open, too short to be worth forwarding. */
export const WORK_FILE_TTL = 300;
export const WORK_BUCKET = "work-files";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function toWorkItem(r: WorkRow): WorkItem {
  return {
    id: r.id,
    doneOn: r.done_on,
    title: plainTitle(r.title),
    kind: r.kind,
    kindLabel: workKindLabel(r.kind),
    note: plainNote(r.note),
    hasFile: Boolean(r.file_path),
    fileName: r.file_path ? plainFileName(r.file_name) : null,
  };
}

/** A client's work items, newest first. An absent table or a failed read is an empty list, never a broken page. */
export async function readWork(clientId: string, db?: SupabaseClient): Promise<WorkItem[]> {
  // The sample client is generated and never read (host.ts); a local fixture run has no database.
  if (isSampleClient(clientId) || (!db && dashFixturePath())) return [];
  const { data, error } = await (db ?? supabaseAdmin())
    .from("work_items")
    .select("id, done_on, title, kind, note, file_path, file_name")
    .eq("client_domain_id", clientId)
    .order("done_on", { ascending: false })
    .order("synced_at", { ascending: false })
    .limit(WORK_LIMIT);
  if (error) {
    if (!absent(error)) console.warn(`[dash] work items read failed: ${error.message}`);
    return [];
  }
  const rows = (data ?? []) as WorkRow[];
  // 20 Dec 2026: a done action in "How well do you articulate your experience?" is on-page work too. It is written to
  // work_items when marked done (proof/edit.ts), but the hub's work sync deletes rows it did not write, so the done
  // action itself is read here as well; a row already there under the same title is not shown twice.
  const have = new Set(rows.map((r) => r.title.trim().toLowerCase()));
  const { data: done, error: dErr } = await (db ?? supabaseAdmin())
    .from("proof_actions")
    .select("id, title, detail, month")
    .eq("client_domain_id", clientId)
    .eq("status", "done")
    .eq("held", false)
    .is("archived_at", null);
  const extra: WorkRow[] = dErr ? [] : ((done ?? []) as { id: string; title: string; detail: string | null; month: string }[])
    .filter((a) => !have.has(a.title.trim().toLowerCase()))
    .map((a) => ({ id: a.id, done_on: a.month, title: a.title, kind: "on_page", note: a.detail, file_path: null, file_name: null }));
  return [...rows, ...extra].sort((a, b) => (a.done_on < b.done_on ? 1 : a.done_on > b.done_on ? -1 : 0)).map(toWorkItem);
}

/** The link a work item's file opens through: the work route on this request's base, never a storage URL. */
export function workFileHref(base: string, slug: string, id: string): string {
  return `${base}/${slug}/work/${id}`;
}

/**
 * The client a work file request may open, or null (a 404). The same three doors as pageData, without its
 * redirects: the hub's view-as token (checked against the database, as access.ts viewAs), then the signed-in
 * member's own list (member.ts clientsFor). A demo link never opens a file: it is not the customer, and the
 * section is not drawn there.
 */
export async function workClient(slug: string): Promise<{ id: string } | null> {
  if (dashFixturePath()) return null;
  if (await demoToken()) return null;
  const view = await viewToken();
  let email: string | null;
  if (view) {
    const v = await viewAs(view, slug);
    if (!v) return null;
    email = v.ownerEmail;
  } else {
    email = await dashEmail();
  }
  if (!email) return null;
  const clients = await clientsFor(email);
  const c = clients.find((x) => x.slug === slug);
  return c ? { id: c.id as string } : null;
}

/**
 * A short signed link to one work item's file, or null when the item is not this client's, has no file, or the
 * table or bucket is not there yet. Made server side with the service role; the bucket stays private.
 */
export async function workFileUrl(clientId: string, id: string): Promise<string | null> {
  if (!UUID.test(id)) return null;
  const db = supabaseAdmin();
  const { data, error } = await db.from("work_items").select("file_path, file_name").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
  if (error) {
    if (!absent(error)) console.warn(`[dash] work file read failed: ${error.message}`);
    return null;
  }
  const row = data as { file_path: string | null; file_name: string | null } | null;
  if (!row?.file_path) return null;
  const name = (row.file_name ?? "").trim();
  const { data: signed, error: sErr } = await db.storage.from(WORK_BUCKET).createSignedUrl(row.file_path, WORK_FILE_TTL, name ? { download: name } : undefined);
  if (sErr || !signed?.signedUrl) {
    console.warn(`[dash] could not sign a work file: ${sErr?.message ?? "no url"}`);
    return null;
  }
  return signed.signedUrl;
}

/**
 * An experience action marked done is also a line in Work completed (Danny, 20 Dec 2026): a work_items row of kind
 * on_page, titled with the action, dated today. The one write to work_items from this app (the hub writes the rest, and
 * its work sync removes any row it did not write, which is why readWork also reads done actions). One row per title, so
 * marking it done again adds nothing. Never fatal to the edit: the action's own status is the record.
 */
export async function logProofWork(clientId: string, by: string, title: string, detail: string | null): Promise<void> {
  try {
    const db = supabaseAdmin();
    const t = title.slice(0, 160);
    const { data, error: readErr } = await db.from("work_items").select("id").eq("client_domain_id", clientId).eq("kind", "on_page").eq("title", t).limit(1);
    if (readErr) { console.warn(`[dash] could not check work items: ${readErr.message}`); return; }
    if (data && data.length) return;
    const { error } = await db.from("work_items").insert({ client_domain_id: clientId, done_on: new Date().toISOString().slice(0, 10), title: t, kind: "on_page", note: detail ? detail.slice(0, 2000) : null, added_by: by.slice(0, 120) });
    if (error) console.warn(`[dash] could not log work: ${error.message}`);
  } catch (e) {
    console.warn(`[dash] could not log work: ${(e as Error).message}`);
  }
}
