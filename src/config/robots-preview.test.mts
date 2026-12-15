import assert from "node:assert/strict";
import { test } from "node:test";

import { PREVIEW_AGENTS, ROBOTS_AGENTS, previewRules } from "./robots-agents.ts";

/**
 * 15 Dec 2026: LinkedIn showed "Cannot display preview" for a shared report because robots.txt closed /scan/ and /api/
 * to every agent, `*` included, and LinkedInBot, Twitterbot and Facebook's scraper obey it. The report page stays
 * noindex; what these tests hold is that the fetchers that build a preview are allowed to read the page and the card.
 */
const CLOSED = ["/scan/", "/coverage-check/", "/blog-preview/", "/api/", "/admin/", "/app", "/checkout", "/dashboards", "/partners"];

test("the link-preview fetchers are named", () => {
  for (const ua of ["LinkedInBot", "Twitterbot", "facebookexternalhit"]) assert.ok(PREVIEW_AGENTS.includes(ua), ua);
  assert.ok(PREVIEW_AGENTS.length >= 3);
});

test("a preview fetcher may read a report and its card, and nothing else that is closed", () => {
  const rules = previewRules(CLOSED);
  assert.equal(rules.length, PREVIEW_AGENTS.length);
  for (const r of rules) {
    assert.ok(r.allow.includes("/scan/") && r.allow.includes("/api/scan/"), r.userAgent);
    assert.ok(!r.disallow.includes("/scan/") && !r.disallow.includes("/api/"), r.userAgent + " still shut out of /scan/ or /api/");
    for (const keep of ["/admin/", "/app", "/checkout", "/dashboards", "/partners", "/coverage-check/", "/blog-preview/"]) {
      assert.ok(r.disallow.includes(keep), `${r.userAgent} lost ${keep}`);
    }
  }
});

test("search and AI crawlers stay shut out of reports: no preview agent is among them", () => {
  for (const ua of PREVIEW_AGENTS) assert.ok(!ROBOTS_AGENTS.includes(ua), ua);
});
