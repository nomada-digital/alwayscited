import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { onSiteBy, onSiteCopy } from "../../config/onsite.ts";

/** Danny, 22 Dec 2026: on-site changes are ours to recommend and the client's team to make, except where agreed. */
const ROOT = join(fileURLToPath(import.meta.url), "..", "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

test("by default the client's team makes the changes: recommendation wording and labels", () => {
  for (const slug of ["mortalentboutique-com", "common-agency", "a-new-client"]) assert.equal(onSiteBy(slug), "team");
  const c = onSiteCopy("team");
  assert.equal(c.heading, "What we recommend your team does this month");
  assert.equal(c.note, "We recommend these changes and your team makes them on your site.");
  assert.deepEqual(c.status, { planned: "Recommended", in_progress: "In progress", with_you: "With you", done: "Done" });
  const all = JSON.stringify(Object.values({ ...c, status: Object.values(c.status) }));
  assert.doesNotMatch(all, /we(\u2019|')re doing|we will|we'll|would fix|Fixing these gaps|Planned|On-site work|\u2014/i);
});

test("Propelo keeps the wording it has: we do the work", () => {
  assert.equal(onSiteBy("propelo-co-uk"), "us");
  const c = onSiteCopy("us");
  assert.equal(c.heading, "What we\u2019re doing about it this month");
  assert.equal(c.note, null);
  assert.equal(c.status.planned, "Planned");
  assert.equal(c.empty, "Nothing planned yet this month. We set the first actions from this audit.");
  assert.equal(c.badge, "On-site work");
});

test("census: every surface of the section takes who implements from the one setting, and no client component imports it", () => {
  for (const f of ["src/app/dashboards/[client]/page.tsx", "src/app/dashboards/[client]/proof/page.tsx", "src/app/dashboards/[client]/plan/page.tsx", "src/app/dashboards/[client]/managed/page.tsx"]) assert.match(read(f), /by=\{onSiteBy\(slug\)\}/, f);
  for (const f of ["src/components/dash/ProofSection.tsx", "src/components/dash/OnSiteCard.tsx"]) assert.doesNotMatch(read(f), /STATUS_LABEL|propelo/i, f);
  for (const f of ["src/components/dash/ProofEdit.tsx", "src/lib/proof/rules.ts"]) assert.doesNotMatch(read(f), /config\/onsite/, f);
});
