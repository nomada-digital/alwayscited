/**
 * Raw rows to the Workspace every dashboards page draws (17 Oct 2026). Pure:
 * no I/O, no clock (Raw carries today), so the browser re-derives it after an
 * optimistic edit and `node --test` runs it on hand-made rows.
 *
 * Figures and their bases:
 *  - a prompt's rate is named / answered on the latest reading that has it,
 *    across engines. An engine that did not answer is not a miss.
 *  - a cluster's rate is the same over its live prompts, on the client's
 *    latest reading; its trend is that rate on each reading held.
 *  - a keyword's change is its position a week before minus its position now,
 *    so up the page is positive.
 *  - footprint keywords (the monthly ranking snapshot) and console queries are
 *    sorted into a cluster's groups by the groups' terms: a query containing
 *    any term falls into the first such group. They are shown, never counted
 *    against the plan.
 */

import { otherForm } from "../tracking/plural.ts";
import { isGrowthTier, promptTierOf } from "../tracking/prompt-tiers.ts";
import { effectiveType } from "../tracking/prompt-type.ts";
import { brandKey, subjectKeys } from "../scan/brand-name.ts";

import { allowances, type PlanShape } from "./allowance.ts";
import { sampleConsole } from "./sample.ts";
import { chosenTarget } from "./target.ts";
import { MANAGED_TIERS, STARTER_BY } from "./types.ts";
import type {
  ClusterView,
  ConsoleFig,
  Day,
  Engine,
  GroupView,
  KeywordView,
  PromptView,
  Raw,
  RawAnswer,
  RawConsoleRow,
  RawKeyword,
  RawPrompt,
  RawSerp,
  Workspace,
} from "./types.ts";

/** A URL as host and path, lower-cased with no trailing slash: how two readings of one page are matched. */
export function pathKey(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "").toLowerCase()}`;
  } catch {
    return null;
  }
}

export const ENGINE_ORDER: readonly Engine[] = ["google_aio", "chatgpt", "gemini", "perplexity", "claude"];
/** Readings drawn in a strip or trend. */
export const STRIP_DAYS = 14;
/** Footprint keywords shown per group, by search volume. */
export const FOOTPRINT_PER_GROUP = 12;
/** Console queries surfaced per group that no keyword covers. */
export const DISCOVERED_PER_GROUP = 6;

const live = (r: { stopped_on: string | null }) => r.stopped_on === null;
const lc = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

function addDaysIso(d: Day, n: number): Day {
  return new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** A URL's path, "/" for the homepage; null for no URL. */
export function pathOf(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url, "https://x.invalid");
    return u.pathname.replace(/\/+$/, "") || "/";
  } catch {
    return null;
  }
}

/**
 * The latest change of ranking page in a keyword's daily positions within
 * `days` of its last reading, or null. A swap is the number most likely to
 * look wrong to a customer - the position moves because a different page is
 * being ranked - so it is said beside the position rather than left for them
 * to find. Days with no URL (not in the top 100) are not a swap.
 */
export function pageChangeOf(hist: readonly [Day, number | null, string | null][], days = 14): { from: string; to: string; on: Day } | null {
  const last = hist.at(-1);
  if (!last) return null;
  const since = addDaysIso(last[0], -days);
  let prev: string | null = null;
  let found: { from: string; to: string; on: Day } | null = null;
  for (const [d, , url] of hist) {
    const p = pathOf(url);
    if (!p) continue;
    if (prev !== null && p !== prev && d >= since) found = { from: prev, to: p, on: d };
    prev = p;
  }
  return found;
}

export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

/** Does this query fall into a group with these terms? */
export function matchesTerms(query: string, terms: readonly string[]): boolean {
  const q = lc(query);
  return terms.some((t) => t && q.includes(lc(t)));
}

type Verdict = "named" | "missed" | "none";
const verdictOf = (a: RawAnswer): Verdict => (!a.answered ? "none" : a.named ? "named" : "missed");

function rateOf(rows: readonly RawAnswer[]): number | null {
  const answered = rows.filter((a) => a.answered);
  return answered.length ? answered.filter((a) => a.named).length / answered.length : null;
}

/** `beta`: the dashboards beta switch (28 Nov 2026, dash/beta-flag.ts). Off, the workspace carries none of the failed-read, place, AI Overview, listing or date-range fields. */
export type BuildOpts = { plan: PlanShape; sample?: boolean; beta?: boolean };

/**
 * Each plural or singular straight after the keyword it pairs with (18 Oct 2026 brief 2c): the two forms are
 * read side by side, never averaged. Everything else keeps its order.
 */
export function pairsBeside<T extends { id: string | null; pairOf?: string | null }>(rows: readonly T[]): T[] {
  const ids = new Set(rows.map((r) => r.id));
  const out: T[] = [];
  for (const r of rows) {
    if (r.pairOf && ids.has(r.pairOf)) continue;
    out.push(r, ...rows.filter((p) => p.pairOf && p.pairOf === r.id));
  }
  return out;
}

/** Clicks and impressions summed, position impression-weighted, across a query's rows. */
function figOf(rs: readonly RawConsoleRow[], range = false): ConsoleFig {
  const clicks = rs.reduce((n, r) => n + r.clicks, 0);
  const impr = rs.reduce((n, r) => n + r.impressions, 0);
  const pi = rs.reduce((n, r) => n + (r.position == null ? 0 : r.impressions), 0);
  const pw = rs.reduce((n, r) => n + (r.position == null ? 0 : Number(r.position) * r.impressions), 0);
  const to = rs.reduce<Day | null>((m, r) => (m === null || r.period_end > m ? r.period_end : m), null);
  return { clicks, impr, ctr: impr ? clicks / impr : 0, pos: pi ? Math.round((pw / pi) * 10) / 10 : (rs.find((r) => r.position != null)?.position ?? null), ...(range && to ? { to, from: addDaysIso(to, -27) } : {}) };
}

/** The same page, give or take scheme, www and a trailing slash. */
function samePage(a: string, b: string): boolean {
  const n = (u: string) => u.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[?#].*$/, "").replace(/\/$/, "");
  return !!a && !!b && n(a) === n(b);
}

export function buildWorkspace(raw: Raw, opts: BuildOpts): Workspace {
  const dates = [...new Set(raw.answers.map((a) => a.run_date))].sort();
  const strip = dates.slice(-STRIP_DAYS);
  const recent = new Set(dates.slice(-7));
  const own = raw.client.domain.replace(/^www\./, "").toLowerCase();
  const latest = dates[dates.length - 1] ?? null;
  const lastRun = [...raw.runs].sort((a, b) => a.run_date.localeCompare(b.run_date)).at(-1) ?? null;
  const seen = new Set(raw.answers.map((a) => a.engine));
  const engines = ENGINE_ORDER.filter((e) => seen.has(e) || (lastRun?.engines ?? []).includes(e));

  // Answers by prompt, and by prompt and day.
  const byPrompt = new Map<string, RawAnswer[]>();
  for (const a of raw.answers) {
    const l = byPrompt.get(a.question_id) ?? [];
    l.push(a);
    byPrompt.set(a.question_id, l);
  }

  const promptView = (p: RawPrompt): PromptView => {
    const rows = byPrompt.get(p.id) ?? [];
    const last = rows.reduce<Day | null>((m, a) => (m === null || a.run_date > m ? a.run_date : m), null);
    const onLast = last ? rows.filter((a) => a.run_date === last) : [];
    const cells: PromptView["cells"] = {};
    const days: PromptView["days"] = {};
    for (const e of engines) {
      const hit = onLast.find((a) => a.engine === e);
      cells[e] = hit ? verdictOf(hit) : null;
      days[e] = strip.map((d) => {
        const r = rows.find((a) => a.run_date === d && a.engine === e);
        return r ? verdictOf(r) : null;
      });
    }
    const ptype = effectiveType(p);
    const placed = onLast.filter((a) => a.answered && a.named && a.list_pos);
    const place = placed.length
      ? { best: Math.min(...placed.map((a) => a.list_pos!)), of: Math.max(...placed.map((a) => a.list_of ?? a.list_pos!)), first: placed.filter((a) => a.list_pos === 1).length, placed: placed.length }
      : null;
    const read = onLast.filter((a) => a.verdict);
    const rivalCount = new Map<string, number>();
    for (const a of read) if (a.verdict === "rival" && a.verdict_rival) rivalCount.set(a.verdict_rival, (rivalCount.get(a.verdict_rival) ?? 0) + 1);
    const verdicts = ptype === "comparison" && read.length
      ? { client: read.filter((a) => a.verdict === "client").length, neutral: read.filter((a) => a.verdict === "neutral").length, rival: read.filter((a) => a.verdict === "rival").length, rivalName: [...rivalCount].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null }
      : null;
    return { id: p.id, text: p.text, angle: p.angle, addedOn: p.added_on, tier: promptTierOf(p.prompt_tier) ?? 1, ptype, place, verdicts, measured: rows.length > 0, rate: rateOf(onLast), cells, days };
  };

  // Keywords: daily positions.
  const serpBy = new Map<string, [Day, number | null, string | null][]>();
  const variesOn = new Set<string>();
  // 27 Nov 2026: the client's latest run day, so a keyword last read before it is one whose read failed today; and what each
  // reading says beyond the position (the place it was read for, the AI Overview, pages that list the client).
  const latestRun = raw.serp.reduce<Day | null>((m, s) => (m === null || s.run_date > m ? s.run_date : m), null);
  const seenOn = new Map<string, RawSerp>();
  for (const s of [...raw.serp].sort((a, b) => a.run_date.localeCompare(b.run_date))) {
    seenOn.set(`${s.run_date}|${s.keyword_id}`, s);
    if (s.varies) variesOn.add(`${s.run_date}|${s.keyword_id}`);
    const l = serpBy.get(s.keyword_id) ?? [];
    l.push([s.run_date, s.position, s.url]);
    serpBy.set(s.keyword_id, l);
  }

  // Console rows: the latest period per provider, by query. 16 Nov 2026: each query keeps its rows by page, so a
  // tracked keyword's figure is the one for the page that ranks for it (Search Console as the rankings fallback);
  // before, the query's position was whichever page's row came last.
  const consoleBy = { gsc: new Map<string, ConsoleFig>(), bing: new Map<string, ConsoleFig>() };
  const consolePages = { gsc: new Map<string, RawConsoleRow[]>(), bing: new Map<string, RawConsoleRow[]>() };
  const consoleRows: Record<"gsc" | "bing", RawConsoleRow[]> = { gsc: [], bing: [] };
  for (const prov of ["gsc", "bing"] as const) {
    const rows = raw.consoleRows.filter((r) => r.provider === prov);
    const end = rows.reduce<Day | null>((m, r) => (m === null || r.period_end > m ? r.period_end : m), null);
    const latest = rows.filter((x) => x.period_end === end);
    for (const r of latest) {
      const k = lc(r.query);
      consolePages[prov].set(k, [...(consolePages[prov].get(k) ?? []), r]);
      consoleRows[prov].push(r);
    }
    for (const [k, rs] of consolePages[prov]) consoleBy[prov].set(k, figOf(rs, !!opts.beta));
  }
  const consoleLive = { gsc: consoleBy.gsc.size > 0, bing: consoleBy.bing.size > 0 };
  const sample = !!opts.sample && !consoleLive.gsc && !consoleLive.bing;
  const consoleFor = (k: string, vol: number | null, pos: number | null, url: string | null = null): KeywordView["console"] => {
    if (sample) return { gsc: sampleConsole(k, vol, pos, "gsc"), bing: sampleConsole(k, vol, pos, "bing") };
    const onPage = (prov: "gsc" | "bing") => {
      const rs = consolePages[prov].get(lc(k)) ?? [];
      const mine = url ? rs.filter((r) => samePage(r.page ?? "", url)) : [];
      return mine.length ? figOf(mine, !!opts.beta) : (consoleBy[prov].get(lc(k)) ?? null);
    };
    return { gsc: onPage("gsc"), bing: onPage("bing") };
  };

  const trackedView = (k: RawKeyword): KeywordView => {
    const hist = serpBy.get(k.id) ?? [];
    const cur = hist.at(-1) ?? null;
    const curPos = cur?.[1] ?? null;
    const weekAgo = cur ? [...hist].reverse().find(([d]) => d <= addDaysIso(cur[0], -7)) : undefined;
    const change = curPos !== null && weekAgo && weekAgo[1] !== null ? weekAgo[1] - curPos : null;
    return {
      id: k.id,
      keyword: k.keyword,
      volume: k.search_volume,
      src: "tracked",
      pos: curPos,
      read: !!cur,
      varies: !!cur && variesOn.has(`${cur[0]}|${k.id}`),
      stale: !!opts.beta && !!cur && latestRun !== null && cur[0] < latestRun,
      readOn: opts.beta ? (cur?.[0] ?? null) : null,
      place: !opts.beta ? null : (cur ? seenOn.get(`${cur[0]}|${k.id}`)?.location_name : null)?.split(",")[0]?.trim() || null,
      aio: !opts.beta ? null : (() => { const r = cur ? seenOn.get(`${cur[0]}|${k.id}`) : undefined; return r && r.aio_shown != null ? { shown: !!r.aio_shown, named: !!r.aio_named } : null; })(),
      listed: !opts.beta ? [] : ((cur ? seenOn.get(`${cur[0]}|${k.id}`)?.listed : null) ?? []),
      change,
      url: cur?.[2] ?? null,
      hist: hist.slice(-30).map(([d, p]) => [d, p]),
      console: consoleFor(k.keyword, k.search_volume, curPos, cur?.[2] ?? null),
      addedOn: k.added_on,
      pageChange: pageChangeOf(hist),
      homepage: pathOf(cur?.[2] ?? null) === "/",
      form: k.form ?? "primary",
      pairOf: k.pair_of ?? null,
      suggestPair: (k.form ?? "primary") === "primary" && !raw.keywords.some((x) => live(x) && x.pair_of === k.id) ? (otherForm(k.keyword)?.keyword ?? null) : null,
    };
  };

  const liveKeywords = raw.keywords.filter(live);
  const livePrompts = raw.prompts.filter((p) => live(p) && p.allowance !== "placement");
  // Growth prompts (tiers 2-4) are reported apart; every headline and cluster figure is over the core prompts.
  const growthPrompts = livePrompts.filter((p) => isGrowthTier(p.prompt_tier));
  const corePrompts = livePrompts.filter((p) => !isGrowthTier(p.prompt_tier));
  const trackedKeys = new Set(liveKeywords.map((k) => lc(k.keyword)));

  // Footprint keywords: the first group whose terms match, across clusters in order.
  const liveClusters = raw.clusters.filter(live).sort((a, b) => a.started_on.localeCompare(b.started_on) || a.name.localeCompare(b.name));
  const liveGroups = raw.groups.filter(live).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const groupsOf = (cid: string) => liveGroups.filter((g) => g.cluster_id === cid);
  const allGroups = liveClusters.flatMap((c) => groupsOf(c.id));
  const footBy = new Map<string, KeywordView[]>();
  const foot = [...(raw.footprint?.rows ?? [])].sort((a, b) => (b.v ?? 0) - (a.v ?? 0));
  for (const r of foot) {
    if (trackedKeys.has(lc(r.k))) continue;
    const g = allGroups.find((x) => matchesTerms(r.k, x.terms));
    if (!g) continue;
    const l = footBy.get(g.id) ?? [];
    if (l.length >= FOOTPRINT_PER_GROUP) continue;
    l.push({ id: null, keyword: r.k, volume: r.v, src: "footprint", pos: r.p, change: null, url: r.u, hist: [], console: consoleFor(r.k, r.v, r.p), addedOn: null, pageChange: null, homepage: pathOf(r.u) === "/" });
    footBy.set(g.id, l);
  }

  // Console queries no keyword covers, by group.
  const discoveredFor = (terms: string[], covered: Set<string>): GroupView["discovered"] => {
    const pick = (prov: "gsc" | "bing") =>
      [...consoleBy[prov]]
        .filter(([q]) => !covered.has(q) && matchesTerms(q, terms))
        .sort((a, b) => b[1].impr - a[1].impr)
        .slice(0, DISCOVERED_PER_GROUP)
        .map(([q, f]) => ({ q, ...f }));
    return { gsc: pick("gsc"), bing: pick("bing") };
  };

  const answersOn = (ids: Set<string>, d: Day) => raw.answers.filter((a) => a.run_date === d && ids.has(a.question_id));

  const clusters: ClusterView[] = liveClusters.map((c) => {
    const kws = liveKeywords.filter((k) => k.cluster_id === c.id || (k.cluster_id === null && c.keyword_id === k.id));
    const ps = livePrompts.filter((p) => p.cluster_id === c.id);
    const head = raw.keywords.find((k) => k.id === c.keyword_id) ?? null;
    const headView = head ? trackedView(head) : null;
    const groups: GroupView[] = groupsOf(c.id).map((g) => {
      const tracked = pairsBeside(kws.filter((k) => k.group_id === g.id).map(trackedView));
      const footprint = footBy.get(g.id) ?? [];
      const keywords = [...tracked, ...footprint];
      return {
        id: g.id,
        name: g.name,
        note: g.note,
        terms: g.terms,
        keywords,
        prompts: ps.filter((p) => p.group_id === g.id).map(promptView),
        discovered: discoveredFor(g.terms, new Set(keywords.map((k) => lc(k.keyword)))),
      };
    });
    const groupIds = new Set(groupsOf(c.id).map((g) => g.id));
    const own: GroupView = {
      id: null,
      name: "Not in a group",
      note: null,
      terms: [],
      keywords: pairsBeside(kws.filter((k) => !k.group_id || !groupIds.has(k.group_id)).map(trackedView)),
      prompts: ps.filter((p) => !p.group_id || !groupIds.has(p.group_id)).map(promptView),
      discovered: { gsc: [], bing: [] },
    };
    // the cluster's rate is over its core prompts; its growth prompts are listed with it and reported apart
    const ids = new Set(ps.filter((p) => !isGrowthTier(p.prompt_tier)).map((p) => p.id));
    const headHist = head ? (serpBy.get(head.id) ?? []) : [];
    const norm = (k: string) => k.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
    const startBase = head ? ((raw.baselines ?? []).find((b) => norm(b.keyword) === norm(head.keyword)) ?? null) : null;
    const firstRate = dates.map((d) => rateOf(answersOn(ids, d))).find((r) => r !== null) ?? null;
    const placed = raw.placements.filter((p) => p.cluster_id === c.id && p.status === "live").map((p) => pathKey(p.url)).filter((k): k is string => !!k);
    const placementCitations = placed.length
      ? raw.answers.filter((a) => recent.has(a.run_date) && (a.citations ?? []).some((ct) => placed.includes(pathKey(ct.url) ?? ""))).length
      : 0;
    return {
      id: c.id,
      name: c.name,
      tier: c.tier,
      startedOn: c.started_on,
      headKeyword: head?.keyword ?? null,
      suggested: head?.added_by === STARTER_BY,
      target: chosenTarget(raw.keyPages ?? [], c.id),
      headVolume: head?.search_volume ?? null,
      headPos: headView?.pos ?? null,
      headRead: headView?.read ?? false,
      headStale: headView?.stale ?? false,
      headReadOn: headView?.readOn ?? null,
      headVaries: headView?.varies ?? false,
      headGsc: headView?.console.gsc ?? null,
      headChange: headView?.change ?? null,
      rate: latest ? rateOf(answersOn(ids, latest)) : null,
      rateTrend: strip.map((d) => rateOf(answersOn(ids, d))),
      groups,
      own,
      trackedKeywords: kws.length,
      prompts: ps.length,
      placements: raw.placements.filter((p) => p.cluster_id === c.id),
      inProgress: (raw.inProgress ?? []).filter((p) => p.cluster_id === c.id),
      managed: raw.client.tier !== "tracked" && (MANAGED_TIERS as readonly string[]).includes(c.tier),
      // a recorded baseline (keyword_baselines) replaces the first tracked reading; a null position there is "outside the top 100"
      startPos: startBase ? startBase.position : (headHist.find(([, p]) => p !== null)?.[1] ?? null),
      startPosOn: startBase ? startBase.on_date : null,
      startRate: firstRate,
      placementCitations,
    };
  });

  const looseP = livePrompts.filter((p) => p.cluster_id === null || !liveClusters.some((c) => c.id === p.cluster_id)).map(promptView);
  const clusterKw = new Set(clusters.flatMap((c) => [...c.groups.flatMap((g) => g.keywords), ...c.own.keywords]).map((k) => k.id));
  const looseK = liveKeywords.filter((k) => !clusterKw.has(k.id)).map(trackedView);

  const allIds = new Set(corePrompts.map((p) => p.id));
  const growthIds = new Set(growthPrompts.map((p) => p.id));
  const growthWindow = raw.answers.filter((a) => recent.has(a.run_date) && growthIds.has(a.question_id) && a.answered);
  // where the client sits on the latest reading, over the core prompts: first, top 3, average place
  const onLatest = latest ? raw.answers.filter((a) => a.run_date === latest && allIds.has(a.question_id) && a.answered) : [];
  const ranked = onLatest.filter((a) => a.named && a.list_pos);
  const place = {
    answered: onLatest.length,
    first: ranked.filter((a) => a.list_pos === 1).length,
    top3: ranked.filter((a) => a.list_pos! <= 3).length,
    avg: ranked.length ? Math.round((ranked.reduce((s, a) => s + a.list_pos!, 0) / ranked.length) * 10) / 10 : null,
    firstRate: onLatest.length ? ranked.filter((a) => a.list_pos === 1).length / onLatest.length : null,
  };

  // Brands and sources over the last 7 readings.
  const window = raw.answers.filter((a) => recent.has(a.run_date) && allIds.has(a.question_id));
  // Who is named and who is cited read every live prompt, growth ones included: they are not a figure about the client.
  const windowAll = raw.answers.filter((a) => recent.has(a.run_date) && (allIds.has(a.question_id) || growthIds.has(a.question_id)));
  const subject = subjectKeys(raw.client.brand ?? raw.client.domain, raw.client.domain);
  for (const a of raw.client.brand_aliases ?? []) subject.add(brandKey(a));
  const brandCount = new Map<string, { name: string; answers: number }>();
  for (const a of windowAll) {
    for (const b of new Set((a.brands ?? []).map((x) => String(x)))) {
      const key = brandKey(b);
      if (!key) continue;
      const had = brandCount.get(key);
      brandCount.set(key, { name: had?.name ?? b, answers: (had?.answers ?? 0) + 1 });
    }
  }
  const brands = [...brandCount]
    .map(([key, v]) => ({ name: v.name, answers: v.answers, you: subject.has(key) }))
    .sort((a, b) => b.answers - a.answers || a.name.localeCompare(b.name))
    .slice(0, 15);
  const srcCount = new Map<string, { answers: Set<string>; urls: Set<string>; engines: Set<Engine> }>();
  for (const a of windowAll) {
    const key = `${a.run_date} ${a.question_id} ${a.engine}`;
    for (const c of a.citations ?? []) {
      const d = (c.source_domain ?? hostOf(c.url) ?? "").replace(/^www\./, "").toLowerCase();
      if (!d) continue;
      const s = srcCount.get(d) ?? { answers: new Set(), urls: new Set(), engines: new Set() };
      s.answers.add(key);
      s.urls.add(c.url);
      s.engines.add(a.engine);
      srcCount.set(d, s);
    }
  }
  const sources = [...srcCount]
    .map(([domain, s]) => ({ domain, answers: s.answers.size, urls: s.urls.size, you: domain === own || domain.endsWith(`.${own}`), engines: ENGINE_ORDER.filter((e) => s.engines.has(e)) }))
    .sort((a, b) => b.answers - a.answers || a.domain.localeCompare(b.domain))
    .slice(0, 40);

  const connections: Workspace["connections"] = {};
  for (const c of raw.connections) connections[c.provider] = c;

  return {
    client: raw.client,
    role: raw.role,
    canWrite: (raw.role === "owner" || raw.role === "editor") && raw.client.status !== "ended",
    today: raw.today,
    engines,
    dates: strip,
    lastRun,
    allowances: allowances(raw, opts.plan),
    clusters,
    loose: { prompts: looseP, keywords: looseK },
    rate: latest ? rateOf(answersOn(allIds, latest)) : null,
    window: {
      readings: recent.size,
      answers: window.filter((a) => a.answered).length,
      named: window.filter((a) => a.answered && a.named).length,
      cited: window.filter((a) => (a.citations ?? []).some((c) => { const h = hostOf(c.url); return !!h && (h === own || h.endsWith(`.${own}`)); })).length,
    },
    rateTrend: strip.map((d) => rateOf(answersOn(allIds, d))),
    place,
    growth: {
      prompts: growthPrompts.map(promptView),
      rate: latest && growthIds.size ? rateOf(answersOn(growthIds, latest)) : null,
      rateTrend: strip.map((d) => (growthIds.size ? rateOf(answersOn(growthIds, d)) : null)),
      answers: growthWindow.length,
      named: growthWindow.filter((a) => a.named).length,
    },
    brands,
    sources,
    opportunities: raw.opportunities,
    connections,
    consoleLive: sample ? { gsc: false, bing: false } : consoleLive,
    footprintOn: raw.footprint?.pulled_on ?? null,
    groupsReady: raw.groupsReady,
    localGrids: raw.localGrids ?? 0,
  };
}

/** Every keyword the client tracks or ranks for in one cluster, for the Google table. */
export function clusterKeywords(c: ClusterView): (KeywordView & { group: string })[] {
  return [...c.groups.flatMap((g) => g.keywords.map((k) => ({ ...k, group: g.name }))), ...c.own.keywords.map((k) => ({ ...k, group: "" }))];
}

/** Footprint rows sent to the browser, by volume: enough for any group's terms to find their matches. */
export const CLIENT_FOOTPRINT_ROWS = 1500;

/**
 * Raw as the browser editor receives it: no answer words, brands or citations,
 * readings only for the strip's days, and the footprint cut to its top rows
 * by volume. The editor re-derives the Workspace from it after every edit, so
 * it must hold everything the cluster view draws, and nothing more.
 */
export function trimRaw(raw: Raw): Raw {
  const dates = [...new Set(raw.answers.map((a) => a.run_date))].sort().slice(-STRIP_DAYS);
  const keep = new Set(dates);
  const serpFrom = dates[0] ?? raw.today;
  return {
    ...raw,
    answers: raw.answers.filter((a) => keep.has(a.run_date)).map((a) => ({ run_date: a.run_date, question_id: a.question_id, engine: a.engine, answered: a.answered, named: a.named, list_pos: a.list_pos ?? null, list_of: a.list_of ?? null, verdict: a.verdict ?? null, verdict_rival: a.verdict_rival ?? null })),
    serp: raw.serp.filter((s) => s.run_date >= addDaysIso(serpFrom, -16)),
    footprint: raw.footprint ? { pulled_on: raw.footprint.pulled_on, rows: [...raw.footprint.rows].sort((a, b) => (b.v ?? 0) - (a.v ?? 0)).slice(0, CLIENT_FOOTPRINT_ROWS) } : null,
    opportunities: [],
  };
}
