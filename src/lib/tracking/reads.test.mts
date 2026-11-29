import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { firstTask, keywordRankRequest, SE_DOMAIN, SERP_DEPTH, TRACKING_SERP_DEPTH } from "../scan/dataforseo-request.ts";
import { FOREIGN_MAX, foreignCount, parseGoogleAio, parseOrganic, rankOf, rankOfRead, serpFault, unwrapByCrumb, unwrapByPlatform } from "../scan/engines.ts";

import { billedCost, failureSummary, keywordOutcome, readFailureReason, readRetryDelay, runOutcome } from "./decide.ts";

/**
 * The 30 Sep 2026 re-run: both pilots partial, every failed read google_aio,
 * each stored with no text, cost 0 and no reason. A failed read is a throw;
 * these hold what a throw now does (retried where worth it, billed cost kept,
 * reason recorded) and what is not a failure at all (a SERP with no Overview).
 */

const runner = readFileSync(new URL("./runner.ts", import.meta.url), "utf8");

test("a SERP with no AI Overview is a silence: answered=false, no throw, and a run of silences is complete", () => {
  const serp = { item_types: ["organic"], items: [{ type: "organic", rank_group: 3, domain: "example.com", url: "https://example.com/a" }] };
  const read = parseGoogleAio(serp);
  assert.equal(read.answered, false);
  assert.equal(read.organic?.length, 1, "the organic results still come back with it");
  assert.equal(runOutcome(21, 0), "complete", "silences are not failures, so no partial");
});

test("retry: 429, 5xx and DataForSEO 5xxxx retry four times with backoff; bad requests, auth and timeouts do not", () => {
  const plenty = 200_000;
  assert.equal(readRetryDelay({ status: 429 }, 0, plenty), 1_000);
  assert.equal(readRetryDelay({ status: 429 }, 1, plenty), 3_000);
  assert.equal(readRetryDelay({ status: 429 }, 2, plenty), 8_000);
  assert.equal(readRetryDelay({ status: 429 }, 3, plenty), 15_000);
  assert.equal(readRetryDelay({ status: 429 }, 4, plenty), null, "four retries (27 Nov 2026), then stop");
  assert.equal(readRetryDelay({ status: 503 }, 0, plenty), 1_000);
  assert.equal(readRetryDelay({ taskStatus: 50000 }, 0, plenty), 1_000);
  assert.equal(readRetryDelay({ taskStatus: 40501 }, 0, plenty), null, "a bad parameter is not retried");
  assert.equal(readRetryDelay({ status: 401 }, 0, plenty), null);
  assert.equal(readRetryDelay({ name: "TimeoutError" }, 0, plenty), null, "a timeout already spent its budget");
  assert.equal(readRetryDelay({ status: 429 }, 0, 9_000), null, "no retry that would not fit inside the run");
});

test("R137: 40101 (the search engine's own server error) retries four times on the same delays", () => {
  const plenty = 200_000;
  let thrown: unknown;
  try {
    firstTask({ tasks: [{ status_code: 40101, status_message: "Internal SE Server Error.", cost: 0 }] });
  } catch (err) {
    thrown = err;
  }
  assert.equal((thrown as { taskStatus?: number }).taskStatus, 40101);
  assert.equal(readRetryDelay(thrown, 0, plenty), 1_000);
  assert.equal(readRetryDelay(thrown, 1, plenty), 3_000);
  assert.equal(readRetryDelay(thrown, 2, plenty), 8_000);
  assert.equal(readRetryDelay(thrown, 3, plenty), 15_000);
  assert.equal(readRetryDelay(thrown, 4, plenty), null, "four retries, then stop");
  assert.equal(readRetryDelay(thrown, 0, 9_000), null, "not past the run's budget");
  assert.equal(readRetryDelay({ taskStatus: 40102 }, 0, plenty), null, "no results is not a server error");
});

test("R137: 40106 with items is a partial read, used; with none it is still a failure", () => {
  const items = [{ type: "ai_overview", items: [{ text: "Brightbook is good." }] }, { type: "organic", rank_group: 4, domain: "ledgerline.com", url: "https://ledgerline.com/" }];
  const task = firstTask({ tasks: [{ status_code: 40106, status_message: "Task completed with partial results.", cost: 0.002, result: [{ items }] }] });
  assert.equal(task.partial, true);
  assert.equal(parseGoogleAio(task.result?.[0]).answered, true, "the Overview that came back is used");
  assert.equal(firstTask({ tasks: [{ status_code: 20000, result: [{ items }] }] }).partial, undefined, "a whole read is not marked");
  assert.throws(() => firstTask({ tasks: [{ status_code: 40106, status_message: "partial", result: [{ items: [] }] }] }), /task 40106/);
  assert.throws(() => firstTask({ tasks: [{ status_code: 40106, status_message: "partial", result: null }] }), /task 40106/);
});

test("R137: on a partial read, not found is not measured; found is still a rank", () => {
  const organic = parseOrganic({ items: [{ type: "organic", rank_group: 4, domain: "ledgerline.com", url: "https://ledgerline.com/" }, { type: "organic", rank_group: 6, domain: "tallyroo.com", url: "https://tallyroo.com/" }] });
  assert.equal(rankOfRead(organic, "tallyroo.com", true), 6);
  assert.equal(rankOfRead(organic, "ownerledger.co", true), undefined, "may sit on the page that did not come back");
  // 3 Nov 2026: a whole read is ten organic results or more (engines.ts SERP_MIN_ORGANIC); this
  // two-result page is thin, so not found on it is not measured either. A full page keeps the miss.
  assert.equal(rankOfRead(organic, "ownerledger.co", false), undefined, "a thin page cannot call a miss");
  const full = parseOrganic({ items: Array.from({ length: 12 }, (_, i) => ({ type: "organic", rank_group: i + 1, domain: `site${i}.example`, url: `https://site${i}.example/` })) });
  assert.equal(rankOfRead(full, "ownerledger.co", false), null, "a whole read keeps not-in-top-20");
});

test("3 Nov 2026: a page of google.com/goto links is not ranked on, found or not", () => {
  const items = Array.from({ length: 19 }, (_, i) =>
    i % 3 === 0
      ? { type: "organic", rank_group: i + 1, domain: `site${i}.example`, url: `https://site${i}.example/` }
      : { type: "organic", rank_group: i + 1, domain: "google.com", url: `https://google.com/goto?url=CAES${i}` },
  );
  const organic = parseOrganic({ items });
  assert.equal(rankOfRead(organic, "site3.example", false), undefined, "a rank on the wrong page is not a rank");
  assert.equal(rankOfRead(organic, "absent.example", false), undefined, "nor is a miss");
  assert.deepEqual(keywordOutcome(undefined, "wrapped"), { failed: true, reason: "degraded SERP: Google's links came back wrapped, so the page is not ranked on" });
  // One google.com result is a real result (a Google product page), not a degraded read.
  const one = parseOrganic({ items: items.map((it, i) => (i === 1 ? it : { ...it, domain: `site${i}.example`, url: `https://site${i}.example/` })) });
  assert.equal(rankOfRead(one, "site4.example", false), 5);
  assert.equal(rankOfRead(one, "absent.example", false), null);
});

test("7 Nov 2026: a wrapped result is ranked on the site its breadcrumb names", () => {
  // As Google served a customer's keyword (UK) on 7 Nov: every link wrapped, every breadcrumb a site.
  const items = Array.from({ length: 20 }, (_, i) => ({
    type: "organic", rank_group: i + 1, domain: "google.com", url: `https://google.com/goto?url=CAES${i}`,
    breadcrumb: i === 6 ? "https://www.talent-boutique.example › household-staff › ..." : i === 2 ? "https://site2.example › a › b" : `https://site${i}.example`,
  }));
  const organic = parseOrganic({ items });
  assert.equal(serpFault(organic), null, "a page whose wrapped links all carry a breadcrumb can be ranked on");
  assert.equal(rankOfRead(organic, "talent-boutique.example", false), 7);
  assert.equal(organic[6].url, "https://www.talent-boutique.example/", "a breadcrumb cut short gives the home page");
  assert.equal(organic[2].url, "https://site2.example/a/b", "a whole one gives the page");
  assert.equal(rankOfRead(organic, "absent.example", false), null, "and a miss is a miss");
  assert.equal(unwrapByCrumb("Tiger Recruitment"), null, "no address in the breadcrumb: nothing to read");
  // Social posts carry no address in the breadcrumb; the platform comes from website_name (Leeds, 7 Nov).
  const social = parseOrganic({ items: items.map((it, i) => (i === 3 || i === 12 ? { ...it, breadcrumb: i === 3 ? "5.9k+ followers" : "1 comment \u00a0\u00b7\u00a0 6 months ago", website_name: i === 3 ? "Instagram\u00a0\u00b7\u00a0someone" : "Facebook\u00a0\u00b7\u00a0A group" } : it)) });
  assert.equal(serpFault(social), null, "wrapped social posts do not make the page degraded");
  assert.equal(social[3].domain, "instagram.com");
  assert.equal(rankOfRead(social, "talent-boutique.example", false), 7);
  assert.equal(unwrapByPlatform("Some Blog \u00b7 a post"), null, "only the known platforms");
  // Wrapped results with no breadcrumb are still the degraded page of 3 Nov.
  const bare = parseOrganic({ items: items.map((it, i) => (i < 3 ? { ...it, breadcrumb: undefined } : it)) });
  assert.equal(serpFault(bare), "wrapped");
});

test("a task DataForSEO failed keeps its status, its billed cost and a short reason", () => {
  let thrown: unknown;
  try {
    firstTask({ tasks: [{ status_code: 40501, status_message: "Invalid Field: 'location_code'.", cost: 0.002 }] });
  } catch (err) {
    thrown = err;
  }
  assert.ok(thrown instanceof Error);
  assert.equal((thrown as { taskStatus?: number }).taskStatus, 40501);
  assert.equal(billedCost(thrown), 0.002);
  assert.equal(readFailureReason(thrown), "task 40501 Invalid Field: 'location_code'.");
  assert.equal(billedCost({ cost: -1 }), 0);
  assert.equal(billedCost(new Error("no cost")), 0);
  assert.equal(readFailureReason(Object.assign(new Error("DataForSEO 429: slow down"), { status: 429 })), "HTTP 429");
  assert.equal(readFailureReason(Object.assign(new Error("aborted"), { name: "TimeoutError" })), "timeout");
});

test("the run's error line groups failures by engine and reason", () => {
  const four = Array.from({ length: 4 }, () => ({ engine: "google_aio", reason: "HTTP 429" }));
  assert.equal(failureSummary(21, four), "4 of 21 reads failed - google_aio: 4 x HTTP 429");
  assert.equal(
    failureSummary(57, [...four, { engine: "google_aio", reason: "timeout" }, { engine: "keyword", reason: "empty SERP: no organic results came back" }]),
    "6 of 57 reads failed - google_aio: 4 x HTTP 429; google_aio: 1 x timeout; keyword: 1 x empty SERP: no organic results came back",
  );
  assert.equal(failureSummary(21, []), null);
});

test("keyword reads: null is outside the top read, an empty SERP is a failed read with a reason", () => {
  assert.deepEqual(keywordOutcome(null), { failed: false, rank: null });
  assert.deepEqual(keywordOutcome(7), { failed: false, rank: 7 });
  assert.deepEqual(keywordOutcome(undefined), { failed: true, reason: "empty SERP: no organic results came back" });
  // The real parser's contract feeding it: no organic results is undefined, results without the domain are null.
  assert.equal(rankOf(parseOrganic({ items: [] }), "example.com"), undefined);
  assert.equal(rankOf(parseOrganic({ items: [{ type: "organic", rank_group: 1, domain: "example.com" }] }), "tallyroo.com"), null);
});

test("14 Nov 2026: the daily tracking reads each keyword to the top 100 in the client's market; the scan stays at 20", () => {
  const uk = (keywordRankRequest("bookkeeping services small business", "UK", TRACKING_SERP_DEPTH).body as Record<string, unknown>[])[0]!;
  const us = (keywordRankRequest("bookkeeping services small business", "US", TRACKING_SERP_DEPTH).body as Record<string, unknown>[])[0]!;
  assert.equal(TRACKING_SERP_DEPTH, 100);
  assert.deepEqual([uk.location_code, uk.language_code, uk.depth], [2826, "en", 100]);
  assert.deepEqual([us.location_code, us.language_code, us.depth], [2840, "en", 100]);
  assert.equal(SERP_DEPTH, 20);
  assert.equal(((keywordRankRequest("x", "UK").body as Record<string, unknown>[])[0]!).depth, 20, "the scan's read is unchanged");
  const dfs = readFileSync(new URL("../scan/dataforseo.ts", import.meta.url), "utf8");
  assert.match(dfs, /keywordRankRequest\(keyword, market, TRACKING_SERP_DEPTH, os, \{ location, poison: local \|\| os !== undefined, phone: local \}\)/, "readKeywordPosition, the tracking read, asks for the top 100, for the keyword's place (27 Nov 2026), as an iPhone when it is a place (29 Nov 2026)");
  assert.match(dfs, /const local = location !== MARKETS\[market\]\.location_code;/);
  const york = (keywordRankRequest("x", "UK", TRACKING_SERP_DEPTH, "macos", { location: 1007266, phone: true, poison: true }).body as Record<string, unknown>[])[0]!;
  assert.deepEqual([york.device, york.os, york.location_code, york.resolve_poisoned_results], ["mobile", "ios", 1007266, true], "a place-named keyword: iPhone, in York, poisoned listings resolved");
  assert.equal(((keywordRankRequest("x", "UK", TRACKING_SERP_DEPTH, "macos").body as Record<string, unknown>[])[0]!).os, "macos", "a country-wide second opinion is still another desktop");
  assert.equal(((keywordRankRequest("x", "UK", TRACKING_SERP_DEPTH).body as Record<string, unknown>[])[0]!).location_code, 2826, "with no place given, the market's country");
  assert.equal(((keywordRankRequest("x", "UK", TRACKING_SERP_DEPTH, undefined, { location: 1007266 }).body as Record<string, unknown>[])[0]!).location_code, 1007266, "a place-named keyword is read for York");
  assert.deepEqual([uk.se_domain, us.se_domain], [SE_DOMAIN.UK, SE_DOMAIN.US], "15 Nov 2026: each market on its own Google");
  assert.ok(SE_DOMAIN.UK.endsWith(["", "co", "uk"].join(".")));
  assert.equal(uk.device, "desktop");
  assert.match(dfs, /const top = pick\.detail\.filter\(\(d\) => d\.rank <= SERP_DEPTH\)/, "only the top 20 is kept as the day's results (27 Nov 2026: from the detailed organic items, with no url invented for a redirect link)");
});

/** Where runner.ts marks a read failed, and whether it still collapses an empty SERP to null. */
export function runnerFaults(source: string): { failedMarks: number; silentNull: boolean; zeroCostFailure: boolean } {
  return {
    failedMarks: [...source.matchAll(/failed: true/g)].length,
    silentNull: /rank:\s*read\.rank\s*\?\?\s*null/.test(source),
    zeroCostFailure: /failed: true[^}]*cost: 0\b|cost: 0,[^}]*failed: true/.test(source),
  };
}

test("census: runner marks a read failed only after its retry loop, keeps billed cost, and never nulls an empty SERP", () => {
  assert.deepEqual(runnerFaults(runner), { failedMarks: 2, silentNull: false, zeroCostFailure: false });
  // 8 Oct 2026 (audit reliability-1 / data-6): the call was failureSummary(reads, failures). The
  // error line now also carries the brand extraction gaps, and they make the run partial.
  assert.match(runner, /failureSummary\(reads, failures, gaps\)/, "the run's error line is the grouped summary, brand gaps included");
  assert.match(runner, /runOutcome\(reads, failures\.length, gaps\.length\)/, "a brand gap makes the run partial");
  assert.match(runner, /readRetryDelay\(err, attempt, remainingMs\(\)\)/);
});

test("census: runner reads which answers brand extraction missed and stores them brands_ok=false (8 Oct 2026, audit reliability-1)", () => {
  // It read only the brands, so a failed batch was stored as naming no other brand on a complete run.
  // extractWithRetry (decide.ts, tested in decide.test.mts) reads failedBlocks and retries them.
  // 8 Oct 2026 (review): was `extractBrands(blocks, context, { signal })` with no signal for
  // extractWithRetry. The signal alone is no deadline - the SDK sleeps out a retry-after
  // without it - so extractWithRetry races each pass against it, and the requests are
  // tallied on `billed` as they leave, so a pass it stops waiting on is still billed.
  assert.match(runner, /await extractWithRetry\(.*\(blocks, billed\) => extractBrands\(blocks, context, \{ signal, billed \}\), remainingMs, signal\)/, "every extraction goes through the retry and the hard deadline, billed live");
  assert.match(runner, /spend\.calls \+= out\.calls;/, "and what it sent is on the run's model calls");
  assert.equal([...runner.matchAll(/extractBrands\(/g)].length, 1, "no extraction around it");
  assert.match(runner, /for \(const i of out\.unread\) unread\.add\(read\[i\]!\);/, "its unread answers are the engine's");
  assert.match(runner, /brands_ok: !unread\.has\(answers\[i\]!\)/, "an unread answer is stored brands_ok=false");
});

test("census probe: an extra failure mark, the old silent null and a zero-cost failure each fire", () => {
  assert.equal(runnerFaults(runner + "\nreturn { failed: true };").failedMarks, 3);
  assert.equal(runnerFaults("return { k, failed: false, rank: read.rank ?? null, url: read.url };").silentNull, true);
  assert.equal(runnerFaults("return { ...base, answered: false, response_text: null, cost: 0, failed: true };").zeroCostFailure, true);
});

test("15 Nov 2026: a UK read full of other countries' sites is no reading - never 'not in the top 100'", () => {
  // Made-up hosts, each on the country code a real read carried: built from parts, as no real host is named here.
  const UK = ["co", "uk"].join(".");
  const host = (name: string, tld: string) => `${name}.${tld === "uk" ? UK : tld}`;
  const page = (domains: string[]) => parseOrganic({ items: domains.map((d, i) => ({ type: "organic", rank_group: i + 1, domain: d, url: `https://${d}/` })) });
  // The shape of Volunteero's UK read on 14 Nov: Canada, the US twice, Ireland among the top 20.
  const foreign = page([host("v1", "uk"), host("v2", "ca"), host("v3", "com"), host("v4", "com"), host("v5", "uk"), host("v6", "uk"), host("v7", "com"), host("v8", "uk"), host("v9", "us"), host("v10", "com"), host("v11", "us"), host("v12", "com"), host("v13", "com"), host("v14", "ie"), host("v15", "com"), host("v16", "com"), host("v17", "com"), host("v18", "org"), host("v19", "uk")]);
  assert.ok(foreignCount(foreign, "UK") >= FOREIGN_MAX);
  assert.equal(serpFault(foreign, "UK"), "foreign");
  assert.equal(rankOfRead(foreign, host("client", "org"), false, "UK"), undefined, "not measured");
  assert.equal(keywordOutcome(undefined, "foreign").failed, true);
  // One foreign site a day, as COMMON's UK page carries: a reading.
  const uk = page([host("a", "uk"), host("b", "com"), host("c", "ie"), host("d", "uk"), host("e", "com"), host("f", "com"), host("g", "org"), host("h", "uk"), host("i", "com"), host("j", "com"), host("k", "com"), host("l", "uk")]);
  assert.equal(serpFault(uk, "UK"), null);
  assert.equal(rankOfRead(uk, host("client", "org"), false, "UK"), null, "a clean miss is still a miss");
  assert.equal(serpFault(uk), null, "no market: the check is not run (the scan)");
});
