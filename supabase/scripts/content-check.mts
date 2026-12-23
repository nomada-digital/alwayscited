/**
 * The suggestion checker by hand, as a dry run: reads each customer's public pages and prints what it would record.
 * It stores nothing; the weekly route (src/app/api/cron/content-check) is the one writer.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON supabase/scripts/content-check.mts <rows.json>
 *
 * rows.json lives outside this public repository: [{ slug, domain, title, month, status, held, redesign, check_spec }].
 */
import { readFileSync } from "node:fs";

import { type CheckSpec, applyCheck, runCheck } from "../../src/lib/proof/check.ts";
import { get } from "../../src/lib/proof/reader.ts";
import type { ActionStatus } from "../../src/lib/proof/rules.ts";

type Row = { slug: string; domain: string; title: string; month: string; status: ActionStatus; status_set_by?: string | null; held?: boolean; redesign?: boolean; check_spec: CheckSpec | null };

const file = process.argv[2];
if (!file) throw new Error("usage: content-check.mts <rows.json>");
const rows = JSON.parse(readFileSync(file, "utf8")) as Row[];
const out = [];
for (const r of rows) {
  if (r.redesign) { out.push({ ...r, check_spec: undefined, outcome: "not run: waiting for their new site" }); continue; }
  const outcome = await runCheck(r.check_spec, r.domain, get);
  const patch = applyCheck(r, outcome, new Date().toISOString());
  out.push({ slug: r.slug, month: r.month, title: r.title, held: !!r.held, status: r.status, would_be: patch?.status ?? r.status, outcome });
}
console.log(JSON.stringify(out, null, 1));
