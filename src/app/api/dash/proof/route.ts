import { viewAs } from "@/lib/dash/access";
import { proofEdit } from "@/lib/proof/edit";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The agency's edits to a customer's proof section (20 Dec 2026), from the hub's "What the customer sees" page. The
 * caller proves itself with the view-as token in the body (the same token that opens the page; checked against
 * dashboard_view_tokens, so it must be live, unrevoked and minted for this slug by a staff member). A customer's
 * session, a demo link or no token is refused: nothing else on the dashboards host reaches this. No model call, no
 * mail, no spend. POST {token, slug, op, ...} -> {ok, message?}
 */
export async function POST(req: Request) {
  let b: Record<string, unknown>;
  try {
    b = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, message: "bad_request" }, { status: 400 });
  }
  const token = typeof b.token === "string" && /^[0-9a-f]{64}$/.test(b.token) ? b.token : "";
  const slug = typeof b.slug === "string" && /^[a-z0-9-]{1,80}$/.test(b.slug) ? b.slug : "";
  if (!token || !slug) return Response.json({ ok: false, message: "forbidden" }, { status: 403 });
  const v = await viewAs(token, slug);
  if (!v || !/^[^@\s]+@nomadadigital\.co\.uk$/i.test(v.by)) return Response.json({ ok: false, message: "forbidden" }, { status: 403 });
  const { data, error } = await supabaseAdmin().from("client_domains").select("id").eq("slug", slug).maybeSingle();
  if (error) return Response.json({ ok: false, message: "unavailable" }, { status: 502 });
  if (!data) return Response.json({ ok: false, message: "not_found" }, { status: 404 });
  const done = await proofEdit(data.id as string, v.by.toLowerCase(), b);
  return Response.json(done, { status: done.ok ? 200 : 400 });
}
