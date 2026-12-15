import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { engineTotals, linkedInShareUrl, namedHeadline, shareLine, xShareUrl } from "./share-text.ts";

const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

test("the headline figure is named in X of Y AI answers, and nothing out of zero", () => {
  assert.equal(namedHeadline(3, 12), "Named in 3 of 12 AI answers");
  assert.equal(namedHeadline(0, 12), "Named in 0 of 12 AI answers");
  assert.equal(namedHeadline(0, 0), null);
  assert.equal(namedHeadline(5, 4), null);
});
test("totals sum the engines", () => {
  assert.deepEqual(engineTotals([{ answered: 5, named: 1 }, { answered: 7, named: 2 }]), { named: 3, total: 12 });
});
test("the share line names the domain and the figure; the links carry the url", () => {
  assert.match(shareLine("vital.agency", 3, 12), /^vital\.agency: named in 3 of 12 AI answers/);
  assert.match(shareLine("vital.agency", 0, 0), /vital\.agency/);
  assert.match(linkedInShareUrl("https://alwayscited.com/scan/abc"), /linkedin\.com.*url=https%3A%2F%2Falwayscited\.com%2Fscan%2Fabc/);
  assert.match(xShareUrl("https://alwayscited.com/scan/abc", "hi"), /twitter\.com\/intent\/tweet\?text=hi&url=/);
});
test("the share link is noindex and its card and tags carry no address or lead data", () => {
  const page = read("../../app/scan/[token]/page.tsx");
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.match(page, /generateMetadata/);
  const share = read("./share.ts");
  assert.doesNotMatch(share, /report_email|lead_name|\.from\("leads"\)/);
  const card = read("../../app/api/scan/[token]/card/route.tsx");
  assert.doesNotMatch(card, /report_email|lead_name/);
});
test("the email option reuses the existing send door and is offered on every report", () => {
  const actions = read("../../components/scan/ResultActions.tsx");
  assert.match(actions, /\/email-report/);
  const view = read("../../components/scan/ResultView.tsx");
  assert.match(view, /<ResultActions /);
});
test("the marks legend is a key, not squares that read as checkboxes", () => {
  const view = read("../../components/scan/ResultView.tsx");
  const legend = view.slice(view.indexOf("function MarksLegend"), view.indexOf("function QuestionTable"));
  assert.match(legend, /borderRadius: "50%"/);
  assert.doesNotMatch(legend, /borderRadius: "4px"/);
});
