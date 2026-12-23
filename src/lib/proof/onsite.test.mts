import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { onSiteCopy } from "../../config/onsite.ts";
import { ONSITE_DEFAULT, shapeOnSite, statusView } from "./content.ts";

/**
 * Danny, 22 Dec 2026: on-site changes are ours to recommend and the client's team to make, except where agreed.
 * 23 Dec 2026: who it is, per customer, moved from a list in config/onsite.ts to client_onsite in the database (this
 * repository is public), and the status a customer reads became Not started, In progress, With you and Done.
 */
const ROOT = join(fileURLToPath(import.meta.url), "..", "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

test("unset reads as the client's team: recommendation wording, and nothing that says we do the work", () => {
  for (const row of [null, undefined, {}, ONSITE_DEFAULT, { made_by: "customer_agency" as const }]) assert.equal(shapeOnSite(row, false).by, "team");
  const c = onSiteCopy("team");
  assert.equal(c.line, "We recommend these changes and your team makes them on your site.");
  assert.doesNotMatch(JSON.stringify(c), /we(\u2019|')re doing|we will|we'll|would fix|Fixing these gaps|Planned|On-site work|developer|agency|\u2014/i);
  assert.deepEqual((["planned", "in_progress", "with_you", "done"] as const).map((s) => statusView(s, false).label), ["Not started", "In progress", "With you", "Done"]);
});

test("where we make the changes, the wording says so, as before", () => {
  assert.equal(shapeOnSite({ made_by: "us" }, false).by, "us");
  const c = onSiteCopy("us");
  assert.equal(c.line, "What we\u2019re doing about it this month.");
  assert.equal(c.empty, "Nothing planned yet this month. We set the first actions from this audit.");
  assert.equal(c.badge, "On-site work");
});

test("waiting for a new site: no recommended-for-your-team wording, whoever makes the change", () => {
  const site = shapeOnSite({ made_by: "us", site_mode: "redesign" }, false);
  assert.equal(site.by, "redesign");
  assert.doesNotMatch(JSON.stringify(onSiteCopy("redesign")), /your team|We recommend these|this month/i);
});

test("census: every surface takes who implements from the stored setting, and no customer is listed in code", () => {
  for (const f of ["src/app/dashboards/[client]/page.tsx", "src/app/dashboards/[client]/proof/page.tsx", "src/app/dashboards/[client]/plan/page.tsx", "src/app/dashboards/[client]/managed/page.tsx"]) assert.match(read(f), /by=\{(proof|view)\.onsite\.by\}/, f);
  for (const f of ["src/components/dash/ProofSection.tsx", "src/components/dash/OnSiteCard.tsx", "src/components/dash/ContentSection.tsx", "src/components/dash/ContentCard.tsx"]) assert.doesNotMatch(read(f), /STATUS_LABEL|propelo/i, f);
  for (const f of ["src/config/onsite.ts", "src/lib/proof/content.ts"]) assert.doesNotMatch(read(f), /[a-z0-9]\.(co\.uk|com|org|agency|io)\b|-co-uk\b|["'][a-z0-9-]+-(com|org|agency)["']/i, `${f} names a site`);
  for (const f of ["src/components/dash/ProofEdit.tsx", "src/lib/proof/rules.ts"]) assert.doesNotMatch(read(f), /config\/onsite/, f);
});
