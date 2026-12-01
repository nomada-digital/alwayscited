import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * The customer email send log (1 Dec 2026, hub suggestion 99). One row per email that reached Resend for a customer:
 * kind, recipient, subject, the customer's slug and the time - never a body, a magic-link URL, a token or a code.
 * Read only by the agency hub through hub_customer(); never shown on the customer's dashboard.
 *
 * Best effort and silent: it runs after the send, so a failed write is logged and changes nothing about what was
 * sent, to whom or when. No customer means no row (the admin test send has none). A caller that has the customer's
 * client_domains id rather than its slug passes `clientIds`.
 */
export type SendKind = "this_week" | "login" | "invite" | "other";

export async function logSend(input: { kind: SendKind; to: string; subject: string; slugs?: string[]; clientIds?: string[] }): Promise<void> {
  try {
    const slugs = new Set(input.slugs ?? []);
    if (input.clientIds?.length) {
      const { data, error } = await supabaseAdmin().from("client_domains").select("slug").in("id", input.clientIds);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) slugs.add(r.slug as string);
    }
    if (!slugs.size) return;
    const rows = [...slugs].map((slug) => ({ kind: input.kind, recipient: input.to.toLowerCase().slice(0, 254), subject: input.subject.slice(0, 300), client_slug: slug }));
    const { error } = await supabaseAdmin().from("email_send_log").insert(rows);
    if (error) throw new Error(error.message);
  } catch (err) {
    console.warn(`[mail] send log not written: ${err instanceof Error ? err.message : String(err)}`);
  }
}
