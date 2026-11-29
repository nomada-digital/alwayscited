import "server-only";

import {
  type BacklinkCompetitor,
  type BacklinksSummary,
  budgetFor,
  type CompetitorDomain,
  DIY_LINK_PATHS,
  type GapDomain,
  type GapPage,
  type LinkRow,
  type MentionCandidate,
  parseBacklinkList,
  parseBacklinksCompetitors,
  parseBacklinksSummary,
  parseBulkNewLost,
  parseBulkRanks,
  parseBulkReferringDomains,
  parseContentSearch,
  parseDomainIntersection,
  parseNewLostSeries,
  parsePageIntersection,
  type SeriesWeek,
  DIY_FREE_PATHS,
  DIY_PATHS,
  type DiyRequest,
  firstTask,
  type InstantPage,
  type Intent,
  type LabsStatus,
  type Microdata,
  type ParsedPage,
  parseBacklinksFilters,
  parseCompetitorsDomain,
  parseContentParsing,
  parseInstantPage,
  parseLabsStatus,
  parseMicrodata,
  parseKeywordDifficulty,
  parseKeywordSuggestions,
  parseRankedKeywords,
  parseRelatedKeywords,
  type ResearchedKeyword,
  parseRelevantPages,
  type RankedKeywords,
  type RelevantPage,
  keywordIntentRequest,
  keywordIntents,
  keywordRankRequest,
  keywordVolumeRequest,
  keywordVolumes,
  mapsPointRequest,
  renderedPageRequest,
  requestFor,
  SERP_DEPTH,
  TRACKING_SERP_DEPTH,
  taskCost,
} from "./dataforseo-request.ts";
import { type MapsHit, parseMapsResult, rankOfCid } from "@/lib/local/grid";

import { MARKETS, type Market } from "./domain";
import { type Engine, type EngineRead, type OrganicHit, PARSERS, parseOrganic, rankOfRead, serpFault } from "./engines";
import { analyseKeywordResult, type Listed } from "./keyword-read";

/**
 * The HTTP half. Everything that can be decided without a credential or a
 * socket - what we ask for, how long we allow it, how a task is read back -
 * lives in `dataforseo-request.ts`, where `request-shape.test.mts` runs it.
 * Do not move any of it back: this module imports `server-only`, and Node's
 * runner cannot load that, so anything in here has no executor.
 */

const BASE = "https://api.dataforseo.com";

/** partial: DataForSEO answered 40106 with items - some pages missing, the rest used (R137). */
export type EngineResult = EngineRead & { cost: number; partial: boolean };

function auth(): string {
  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;
  if (!login || !password) {
    throw new Error("DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD must be set.");
  }
  return Buffer.from(`${login}:${password}`).toString("base64");
}

async function post(path: string, body: unknown, timeoutMs: number): Promise<Record<string, unknown>> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { authorization: `Basic ${auth()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const err = new Error(`DataForSEO ${res.status}: ${detail.slice(0, 300)}`);
    (err as { status?: number }).status = res.status;
    throw err;
  }
  return (await res.json()) as Record<string, unknown>;
}

/**
 * Ask one engine one question. Cost is whatever DataForSEO billed for the task.
 *
 * budgetMs is what is left of the whole run. The per-engine timeouts go up to
 * 130 seconds because that is what the scrapers document, and a read started
 * near the end of a run would happily spend all of it - past the pipeline
 * deadline, past the platform ceiling, and into a function that gets killed
 * with the scan still marked running. So the shorter of the two wins, and a
 * read that cannot finish inside what is left is abandoned rather than allowed
 * to outlive the run it belongs to.
 */
export async function readEngine(
  engine: Engine,
  question: string,
  market: Market,
  budgetMs?: number,
): Promise<EngineResult> {
  const { path, body, timeoutMs } = requestFor(engine, question, market);
  const raw = await post(path, body, budgetFor(timeoutMs, budgetMs));
  const task = firstTask(raw);
  return { ...PARSERS[engine](task.result?.[0]), cost: taskCost(task), partial: task.partial === true };
}

/**
 * `readSearchVolumes` was here and came out on 20 September 2026.
 *
 * It called `/v3/ai_optimization/ai_keyword_data/keywords_search_volume/live`
 * once per scan for the whole question set. Removed on Danny's instruction: it
 * was a serial third-party round trip inside the phase the progress bar holds
 * at 85%, for a figure this site already tells visitors it does not use.
 *
 * That last part is not a rationalisation after the fact - it is published
 * copy on two surfaces and it predates the removal. The homepage FAQ answers
 * "Why is there no search volume anywhere in this?" with a dated reading
 * ("On a real scan we ran in September, every question came back at zero
 * volume"), and the confirm screen's own footer reads "No search volume
 * against them, deliberately". The code was paying for the number on every
 * scan while both surfaces said we do not use one; the removal closes that,
 * and no copy changed because none of it was false.
 *
 * `request-shape.test.mts` refuses the endpoint by name. A removal rots back
 * in, so it is asserted rather than merely done.
 *
 * Both of those copy lines changed on 27 Sep 2026 (R42), when volume came
 * back for a derived head keyword - `readKeywordVolumes` below. The FAQ now
 * answers "Do you use search volume?" and the confirm footer promises the
 * keyword line the result shows.
 */

/**
 * Where a domain ranks on Google, UK against US - 25 September 2026.
 *
 * Feeds rule 3 of `market-pick.ts`: a .com, .ai or .co says nothing about
 * where a company's buyers are, so the scan asks DataForSEO Labs for the
 * domain's organic footprint in each market and opens on the larger one. Two
 * `domain_rank_overview/live` tasks, run together, a few cents between them.
 *
 * Never fatal and never slow: each read has its own short timeout, and a read
 * that fails or returns nothing is a null footprint, which `pickMarket`
 * answers with the US default. A visitor must never lose a scan to this.
 */
export async function readRankingFootprint(
  domain: string,
): Promise<{ uk: { etv: number; count: number } | null; us: { etv: number; count: number } | null; cost: number }> {
  const one = async (location_code: number) => {
    try {
      const raw = await post(
        "/v3/dataforseo_labs/google/domain_rank_overview/live",
        [{ target: domain, location_code, language_code: "en" }],
        6000,
      );
      const task = firstTask(raw) as { cost?: number; result?: { items?: { metrics?: { organic?: { etv?: number; count?: number } } }[] }[] };
      const organic = task.result?.[0]?.items?.[0]?.metrics?.organic;
      const footprint = organic ? { etv: Number(organic.etv) || 0, count: Number(organic.count) || 0 } : null;
      return { footprint, cost: Number(task.cost) || 0 };
    } catch (err) {
      console.warn(`[scan] ranking footprint read failed for ${domain} at ${location_code}: ${err instanceof Error ? err.message : String(err)}`);
      return { footprint: null, cost: 0 };
    }
  };
  const [uk, us] = await Promise.all([one(2826), one(2840)]);
  return { uk: uk.footprint, us: us.footprint, cost: uk.cost + us.cost };
}

/**
 * A domain's organic traffic in every location DataForSEO Labs has it, in one task - 7 November 2026, for the
 * placement shortlist's market gate (lib/csm/host-gates.ts). `domain_rank_overview/live` with no location answers one
 * item per location and language, about $0.02. Throws on failure; the caller decides what an unread host means.
 */
export async function readTrafficByLocation(domain: string): Promise<{ items: { location_code?: unknown; metrics?: { organic?: { etv?: unknown } } }[]; cost: number }> {
  const raw = await post("/v3/dataforseo_labs/google/domain_rank_overview/live", [{ target: domain }], 15000);
  const task = firstTask(raw) as { cost?: number; result?: { items?: { location_code?: unknown; metrics?: { organic?: { etv?: unknown } } }[] }[] };
  return { items: task.result?.[0]?.items ?? [], cost: Number(task.cost) || 0 };
}

/**
 * Monthly Google searches for the derived head keywords - one task for the
 * whole scan (R39, Danny, 27 Sep 2026). The request shape and the reader live
 * in `dataforseo-request.ts`; this is the one door that sends it.
 */
export async function readKeywordVolumes(
  keywords: readonly string[],
  market: Market,
  budgetMs?: number,
): Promise<{ volumes: Map<string, number | null>; cost: number }> {
  const { path, body, timeoutMs } = keywordVolumeRequest(keywords, market);
  const task = firstTask(await post(path, body, budgetFor(timeoutMs, budgetMs)));
  return { volumes: keywordVolumes(task), cost: taskCost(task) };
}

/**
 * The primary search intent of each candidate cluster keyword (BRIEF-3 C1,
 * decision 3). One batched task; no location. Not yet called - C1's
 * `/api/scan/[token]/questions` change wires it, as a registered paid door.
 */
export async function readKeywordIntents(
  keywords: readonly string[],
  budgetMs?: number,
): Promise<{ intents: Map<string, Intent | null>; cost: number }> {
  const { path, body, timeoutMs } = keywordIntentRequest(keywords);
  const task = firstTask(await post(path, body, budgetFor(timeoutMs, budgetMs)));
  return { intents: keywordIntents(task), cost: taskCost(task) };
}

/**
 * Where the scan's domain ranks in Google's top SERP_DEPTH for one chosen
 * keyword (R40). Null outside the depth read, undefined when the SERP came
 * back empty - `rankOf`'s contract, shared with the question-level read.
 */
export async function readKeywordRank(
  keyword: string,
  domain: string,
  market: Market,
  budgetMs?: number,
): Promise<{ rank: number | null | undefined; cost: number; fault: ReturnType<typeof serpFault> }> {
  const { path, body, timeoutMs } = keywordRankRequest(keyword, market);
  const task = firstTask(await post(path, body, budgetFor(timeoutMs, budgetMs)));
  const organic = parseOrganic(task.result?.[0]);
  return { rank: rankOfRead(organic, domain, task.partial === true), cost: taskCost(task), fault: serpFault(organic) };
}

/**
 * The same read as `readKeywordRank`, keeping the URL of the domain's
 * best-ranking page as well - the daily tracking runner stores both (T1,
 * 29 Sep 2026). One request shape, one ranker; only what is kept differs.
 */
export type KeywordRead = {
  rank: number | null | undefined;
  url: string | null;
  cost: number;
  top: { rank: number; domain: string; url: string | null }[];
  fault: ReturnType<typeof serpFault>;
  /** The DataForSEO location the page was read for: a city for a place-named keyword, else the country. */
  location: number;
  /** An AI Overview showed for the search, and whether it names the client (its text, or the client's site among its sources). */
  aio: { shown: boolean; named: boolean | null };
  /** Third-party pages in the top 10 whose title or snippet names the client (a directory or partner page), kept apart from the client's own position. */
  listed: Listed[];
};

export async function readKeywordPosition(
  keyword: string,
  domain: string,
  market: Market,
  budgetMs?: number,
  ctx: {
    location?: number;
    names?: (text: string) => boolean;
    resolve?: (url: string) => Promise<string | null>;
    /** The AI Overview for the search, read apart from the SERP (see below). Null from it means "not read", never "not named". */
    aioOf?: (keyword: string) => Promise<{ shown: boolean; named: boolean; cost: number } | null>;
  } = {},
): Promise<KeywordRead> {
  // 14 Nov 2026: the daily tracking reads to TRACKING_SERP_DEPTH (100); the scan's readKeywordRank stays at SERP_DEPTH.
  // 15 Nov 2026 (Volunteero, #2 in the UK, read absent on four days of seven): Google serves DataForSEO varying pages
  // for the same search at the same moment. A read that does not find the site, or that is no reading (a foreign,
  // thin or wrapped page), is read once more as another desktop; the second counts when it is a reading and the first
  // found nothing. A page that is no reading never becomes "not in the top 100" (rankOfRead, decide.ts keywordOutcome).
  // 27 Nov 2026 (Danny): the read is for the place a keyword names (ctx.location), and its second opinion asks DataForSEO to
  // resolve poisoned listings, as the hub's re-checks do. The AI Overview is NOT asked for on this request: load_async_ai_overview on a
  // city-level read answered 40101 every time (tested 27 Nov, York, 9 of 9), so it is read apart, best-effort, by ctx.aioOf.
  const location = ctx.location ?? MARKETS[market].location_code;
  const names = ctx.names ?? (() => false);
  // 29 Nov 2026 (Danny): a keyword read for a place is read as an iPhone there, with poisoned listings resolved on every read, not
  // only the second (dataforseo-request.ts KeywordReadOpts.phone). A country-wide keyword is read as a desktop, as it always was.
  const local = location !== MARKETS[market].location_code;
  const once = async (os?: "windows" | "macos") => {
    const { path, body, timeoutMs } = keywordRankRequest(keyword, market, TRACKING_SERP_DEPTH, os, { location, poison: local || os !== undefined, phone: local });
    const task = firstTask(await post(path, body, budgetFor(timeoutMs, budgetMs)));
    const a = analyseKeywordResult(task.result?.[0], { domain, market, partial: task.partial === true, names });
    return { ...a, cost: taskCost(task) };
  };
  const first = await once();
  let pick = first;
  let cost = first.cost;
  if (typeof first.rank !== "number") {
    const second = await once("macos").catch(() => null);
    if (second) {
      cost += second.cost;
      if (typeof second.rank === "number" || (first.rank === undefined && second.rank === null)) pick = second;
    }
  }
  const own = domain.toLowerCase().replace(/^www\./, "");
  const isOwn = (d: string) => d === own || d.endsWith(`.${own}`);
  // Never a guessed address: a wrapped result is resolved through its one redirect (goto.ts), else it is unknown.
  const pageOf = async (d: { url: string | null; goto: string | null }) => d.url ?? (d.goto && ctx.resolve ? await ctx.resolve(d.goto) : null);
  const hit = typeof pick.rank === "number" ? pick.detail.find((d) => d.rank === pick.rank && isOwn(d.domain)) : undefined;
  const url = hit ? await pageOf(hit) : null;
  // MS-1 (12 Oct 2026): the page of results this read already paid for - rank, domain and URL of each organic result to
  // SERP_DEPTH - so who else ranks for the cluster keyword is kept day by day rather than thrown away. A wrapped result's url
  // is null unless it was resolved, where it used to be a guess built from the breadcrumb.
  const top = pick.detail.filter((d) => d.rank <= SERP_DEPTH).map((d) => ({ rank: d.rank, domain: d.domain, url: d.url }));
  const listed: Listed[] = [];
  for (const c of pick.candidates.slice(0, 3)) listed.push({ rank: c.rank, domain: c.domain, url: await pageOf(c), title: c.title });
  // The AI Overview, only for a read that can be stood behind (a page that is no reading says nothing about the client).
  // `named` is null until the Overview itself has been read: unknown is not "no".
  let aio: KeywordRead["aio"] = { shown: pick.aio.shown, named: null };
  if (ctx.aioOf && pick.fault === null) {
    const a = await ctx.aioOf(keyword).catch(() => null);
    if (a) { cost += a.cost; aio = { shown: a.shown, named: a.named }; }
  }
  return { rank: pick.rank, url, cost, top, fault: pick.fault, location, aio, listed };
}

/**
 * One point of a map pack geo-grid (22 Oct 2026): the Maps listings there and
 * where the client's listing (by Google CID) sits among them, null when it is
 * not inside depth. Called from `lib/local/run.ts` alone - the weekly grid
 * pass inside the tracking run - and request-shape.test.mts holds it there.
 */
export async function readMapsPoint(
  keyword: string,
  point: { lat: number; lng: number },
  opts: { zoom: number; depth: number; cid: string },
  budgetMs?: number,
): Promise<{ rank: number | null; hits: MapsHit[]; cost: number }> {
  const { path, body, timeoutMs } = mapsPointRequest(keyword, point.lat, point.lng, opts.zoom, opts.depth);
  const task = firstTask(await post(path, body, budgetFor(timeoutMs, budgetMs)));
  const hits = parseMapsResult(task.result?.[0]);
  return { rank: rankOfCid(hits, opts.cid), hits, cost: taskCost(task) };
}

// ───────────────────────────── DIY launch doors ─────────────────────────────

/**
 * One door per DIY launch endpoint (13 Oct 2026, DIY P1; spec 10 section 5.2).
 * Each takes a request built in `dataforseo-request.ts`, refuses one built for
 * another path, posts it, and answers the allow-listed parse with what the
 * task billed. **Called only from `src/lib/diy/core/doors.ts`**, inside the
 * capped `diyRead` - a reservation in the DIY ledger before every paid one -
 * and `request-shape.test.mts` holds each door to that one caller. The two
 * free reads are GETs with no body and cost 0, called only by `freeRead`.
 */

/** What a DIY door answers: the parse, what the task billed, and how many rows came back (Labs bills per row). */
export type DiyAnswer<T> = { value: T; cost: number; rows: number | null; partial: boolean };

async function get(path: string, timeoutMs: number): Promise<Record<string, unknown>> {
  const res = await fetch(`${BASE}${path}`, {
    method: "GET",
    headers: { authorization: `Basic ${auth()}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const err = new Error(`DataForSEO ${res.status}: ${detail.slice(0, 300)}`);
    (err as { status?: number }).status = res.status;
    throw err;
  }
  return (await res.json()) as Record<string, unknown>;
}

function diyTask(req: DiyRequest, path: string) {
  if (req.path !== path) throw new Error(`a ${req.endpoint} request was handed to the ${path} door`);
}

const itemsOf = (result: unknown): number => {
  const first = Array.isArray(result) ? (result[0] as { items?: unknown } | undefined) : undefined;
  return Array.isArray(first?.items) ? first.items.length : 0;
};

export async function readDiyRankedKeywords(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<RankedKeywords>> {
  diyTask(req, DIY_PATHS.ranked_keywords);
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { value: parseRankedKeywords(task), cost: taskCost(task), rows: itemsOf(task.result), partial: task.partial === true };
}

/** 17 Oct 2026, keyword research: Labs keyword_suggestions, related_keywords and bulk_keyword_difficulty. */
export async function readDiyKeywordSuggestions(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<ResearchedKeyword[]>> {
  diyTask(req, DIY_PATHS.keyword_suggestions);
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { value: parseKeywordSuggestions(task), cost: taskCost(task), rows: itemsOf(task.result), partial: task.partial === true };
}

export async function readDiyRelatedKeywords(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<ResearchedKeyword[]>> {
  diyTask(req, DIY_PATHS.related_keywords);
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { value: parseRelatedKeywords(task), cost: taskCost(task), rows: itemsOf(task.result), partial: task.partial === true };
}

export async function readDiyKeywordDifficulty(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<{ keyword: string; kd: number | null }[]>> {
  diyTask(req, DIY_PATHS.keyword_difficulty);
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { value: parseKeywordDifficulty(task), cost: taskCost(task), rows: itemsOf(task.result), partial: task.partial === true };
}

export async function readDiyRelevantPages(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<RelevantPage[]>> {
  diyTask(req, DIY_PATHS.relevant_pages);
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { value: parseRelevantPages(task), cost: taskCost(task), rows: itemsOf(task.result), partial: task.partial === true };
}

export async function readDiyCompetitorsDomain(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<CompetitorDomain[]>> {
  diyTask(req, DIY_PATHS.competitors_domain);
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { value: parseCompetitorsDomain(task), cost: taskCost(task), rows: itemsOf(task.result), partial: task.partial === true };
}

export async function readDiyInstantPage(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<{ taskId: string | null; page: InstantPage | null }>> {
  diyTask(req, DIY_PATHS.instant_pages);
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { value: parseInstantPage(task), cost: taskCost(task), rows: 1, partial: task.partial === true };
}

export async function readDiyMicrodata(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<Microdata>> {
  diyTask(req, DIY_PATHS.microdata);
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { value: parseMicrodata(task), cost: taskCost(task), rows: 0, partial: task.partial === true };
}

export async function readDiyContentParsing(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<ParsedPage | null>> {
  diyTask(req, DIY_PATHS.content_parsing);
  const markdown = (req.body as { markdown_view?: unknown }[])[0]?.markdown_view === true;
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { value: parseContentParsing(task, { markdown }), cost: taskCost(task), rows: 1, partial: task.partial === true };
}

/**
 * The scan's own door onto a browser-rendered homepage (30 Oct 2026), for a
 * site whose bot filter refused our plain fetch. Not readDiyContentParsing: that
 * is a client's DIY read and is reserved on their ledger in doors.ts, and a
 * free-scan visitor has no ledger. The cost comes back for the caller to log.
 */
export async function readRenderedPage(url: string, budgetMs: number): Promise<{ page: ParsedPage | null; cost: number }> {
  const req = renderedPageRequest(url);
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { page: parseContentParsing(task, { markdown: true }), cost: taskCost(task) };
}

/** Free: when Labs data last refreshed. */
export async function readLabsStatus(): Promise<LabsStatus> {
  return parseLabsStatus(firstTask(await get(DIY_FREE_PATHS.labs_status, 15_000)));
}

/** Free: the Backlinks filter names. It answers whatever the account's access; it does not prove access (04 section 1). */
export async function readBacklinksFilters(): Promise<{ groups: Record<string, string[]> }> {
  return parseBacklinksFilters(firstTask(await get(DIY_FREE_PATHS.backlinks_filters, 15_000)));
}

// ───────────────────────────── DIY wave 3 doors ─────────────────────────────

/**
 * One door per Backlinks and Content Analysis read (13 Oct 2026, DIY P10;
 * spec 10 sections 5.2 and 7.11), as the launch doors above are: each takes
 * its request built in `dataforseo-request.ts`, refuses one built for another
 * path, posts it and answers the allow-listed parse with what the task
 * billed and the rows that came back. Called only from
 * `src/lib/diy/core/doors.ts`, inside the capped `diyRead`
 * (`request-shape.test.mts`). A task DataForSEO refuses - 40204 for an
 * account without Backlinks access - throws through `firstTask` with its
 * code, the ledger records the code, and the Links page reads access from it
 * (links/access.ts).
 */

/** The rows a result's items came to, or 1 for a one-object result (the summary). */
const resultRows = (result: unknown): number => {
  const first = Array.isArray(result) ? (result[0] as Record<string, unknown> | undefined) : undefined;
  if (!first) return 0;
  return Array.isArray(first.items) ? first.items.length : 1;
};

async function linkTask(req: DiyRequest, path: string, budgetMs: number) {
  diyTask(req, path);
  const task = firstTask(await post(req.path, req.body, budgetFor(req.timeoutMs, budgetMs)));
  return { task, cost: taskCost(task), rows: resultRows(task.result), partial: task.partial === true };
}

export async function readDiyBacklinksSummary(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<BacklinksSummary | null>> {
  const t = await linkTask(req, DIY_LINK_PATHS.backlinks_summary, budgetMs);
  return { value: parseBacklinksSummary(t.task), cost: t.cost, rows: t.rows, partial: t.partial };
}

export async function readDiyBacklinkList(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<{ total: number | null; rows: LinkRow[] }>> {
  const t = await linkTask(req, DIY_LINK_PATHS.backlinks_links, budgetMs);
  return { value: parseBacklinkList(t.task), cost: t.cost, rows: t.rows, partial: t.partial };
}

export async function readDiyNewLostSeries(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<SeriesWeek[]>> {
  const t = await linkTask(req, DIY_LINK_PATHS.backlinks_series, budgetMs);
  return { value: parseNewLostSeries(t.task), cost: t.cost, rows: t.rows, partial: t.partial };
}

export async function readDiyBulkRanks(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<Record<string, number | null>>> {
  const t = await linkTask(req, DIY_LINK_PATHS.backlinks_bulk_ranks, budgetMs);
  return { value: parseBulkRanks(t.task), cost: t.cost, rows: t.rows, partial: t.partial };
}

export async function readDiyBulkReferringDomains(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<Record<string, number | null>>> {
  const t = await linkTask(req, DIY_LINK_PATHS.backlinks_bulk_domains, budgetMs);
  return { value: parseBulkReferringDomains(t.task), cost: t.cost, rows: t.rows, partial: t.partial };
}

export async function readDiyBulkNewLost(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<Record<string, { newDomains: number | null; lostDomains: number | null }>>> {
  const t = await linkTask(req, DIY_LINK_PATHS.backlinks_bulk_new_lost, budgetMs);
  return { value: parseBulkNewLost(t.task), cost: t.cost, rows: t.rows, partial: t.partial };
}

export async function readDiyDomainGap(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<{ total: number | null; rows: GapDomain[] }>> {
  const t = await linkTask(req, DIY_LINK_PATHS.backlinks_domain_gap, budgetMs);
  return { value: parseDomainIntersection(t.task), cost: t.cost, rows: t.rows, partial: t.partial };
}

export async function readDiyPageGap(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<{ total: number | null; rows: GapPage[] }>> {
  const t = await linkTask(req, DIY_LINK_PATHS.backlinks_page_gap, budgetMs);
  return { value: parsePageIntersection(t.task), cost: t.cost, rows: t.rows, partial: t.partial };
}

export async function readDiyBacklinksCompetitors(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<BacklinkCompetitor[]>> {
  const t = await linkTask(req, DIY_LINK_PATHS.backlinks_competitors, budgetMs);
  return { value: parseBacklinksCompetitors(t.task), cost: t.cost, rows: t.rows, partial: t.partial };
}

export async function readDiyContentSearch(req: DiyRequest, budgetMs: number): Promise<DiyAnswer<{ total: number | null; rows: MentionCandidate[] }>> {
  const t = await linkTask(req, DIY_LINK_PATHS.content_search, budgetMs);
  return { value: parseContentSearch(t.task), cost: t.cost, rows: t.rows, partial: t.partial };
}
