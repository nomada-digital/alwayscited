import { NextResponse } from "next/server";

import { constantTimeEqual } from "@/lib/constant-time";
import { WEEKLY_CHECK_SETTING, runContentChecks } from "@/lib/proof/check-run";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * The weekly read of customers' sites for their on-site suggestions (Danny, 23 Dec 2026). Scheduled for Monday 06:30 UTC
 * and **switched off**: it does nothing until `app_settings.content_check_weekly` is true. Plain page reads only: no
 * model call, no vendor spend, no mail.
 *
 * Vercel Cron calls this with Authorization: Bearer <CRON_SECRET>.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!constantTimeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data, error } = await supabaseAdmin().from("app_settings").select("value").eq("key", WEEKLY_CHECK_SETTING).maybeSingle();
  // a switch that cannot be read is off
  if (error || data?.value !== true) return NextResponse.json({ ok: true, ran: false, why: "switched off" });
  try {
    return NextResponse.json({ ok: true, ran: true, ...(await runContentChecks()) });
  } catch (e) {
    console.error(`[content-check] ${(e as Error).message}`);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
