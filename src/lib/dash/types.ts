/**
 * The dashboards host's data, as stored (Raw) and as drawn (Workspace).
 *
 * Raw is one client's rows, read in one pass (load.ts) or from a snapshot in a
 * local run (fixture.ts). Workspace is everything a page draws, derived from
 * Raw by model.ts with no I/O, so the same derivation runs on the server, in
 * the browser after an optimistic edit, and under `node --test`.
 */

import type { KeyPageRow } from "./target.ts";

export type Day = string;

/** The plans whose clusters we work on each month (17 Oct 2026). A cluster is managed when its tier is one of these. */
export const MANAGED_TIERS = ["mentioned", "cited", "everywhere"] as const;
export type Engine = "google_aio" | "chatgpt" | "gemini" | "perplexity" | "claude";
export type TierKey = "tracked" | "mentioned" | "cited" | "everywhere";

export type RawClient = {
  id: string;
  slug: string;
  domain: string;
  brand: string | null;
  market: string;
  tier: TierKey;
  status: string;
  started_on: Day | null;
  cluster_limit: number;
  trial_ends_at: string | null;
  payment_status: string | null;
  brand_aliases: string[];
  /**
   * The clusters the plan is paid to work on (7 Nov 2026): the Stripe order's quantity, or null where there is no
   * order (invoiced, or a snapshot). A cluster added self-serve fills one of these first and is otherwise tracking
   * only (ops.ts addedClusterTier). Absent on a snapshot taken before then.
   */
  plan_slots?: number | null;
  /** What this client's package leaves out of its tier: "placements", "insertions", "schema" or "pr" (8 Nov 2026). */
  excluded_deliverables?: string[];
};

/** tracked_keywords.added_by for a keyword picked for the buyer at signup (tracking/starter.ts, 22 Oct 2026). */
export const STARTER_BY = "starter";

export type RawCluster = { id: string; name: string; keyword_id: string | null; tier: string; started_on: Day; stopped_on: Day | null };
export type RawGroup = { id: string; cluster_id: string; name: string; note: string | null; terms: string[]; position: number; stopped_on: Day | null };
export type RawKeyword = {
  id: string;
  keyword: string;
  search_volume: number | null;
  intent: string | null;
  added_on: Day;
  stopped_on: Day | null;
  /** 18 Oct 2026 (brief 2c): "primary", or a primary's free "plural" / "singular" (pair_of names it). Absent = primary. */
  form?: "primary" | "plural" | "singular";
  pair_of?: string | null;
  cluster_id: string | null;
  group_id: string | null;
  /** Who added it: "nomada", a member's email, or "starter" - picked for the buyer at signup (starter.ts, 22 Oct 2026). */
  added_by?: string | null;
};
export type RawPrompt = {
  id: string;
  text: string;
  cluster_id: string | null;
  group_id: string | null;
  angle: string | null;
  added_on: Day;
  stopped_on: Day | null;
  origin_kind?: string | null;
  /** 'placement' for a prompt in the placement allowance (limits.ts), counted apart from the plan's. */
  allowance?: string | null;
  /** 1 exact service, 2 category, 3 category + market, 4 adjacent (18 Nov 2026, tracking/prompt-tiers.ts). Absent is 1. */
  prompt_tier?: number | null;
  /** list, comparison or other: staff's (prompt_type) or the wording's (prompt_type_auto); tracking/prompt-type.ts. */
  prompt_type?: string | null;
  prompt_type_auto?: string | null;
};
export type RawRun = { run_date: Day; status: string; engines: string[] };
// varies (15 Nov 2026, lib/tracking/crosscheck.ts): DataForSEO and Ahrefs read this keyword 10 or more places apart, or one had it and the other did not.
export type ListedHit = { rank: number; domain: string; url: string | null; title: string | null };
export type RawSerp = {
  run_date: Day; keyword_id: string; position: number | null; url: string | null; varies?: boolean;
  /** 27 Nov 2026 (20261127040000): the place the page was read for (null: the country), whether an AI Overview showed and named the client, and third-party pages in the top 10 that name it. */
  location_name?: string | null; aio_shown?: boolean | null; aio_named?: boolean | null; listed?: ListedHit[] | null;
};
export type Citation = { url: string; title?: string | null; source_domain?: string | null; position?: number | null };
export type RawAnswer = {
  run_date: Day;
  question_id: string;
  engine: Engine;
  answered: boolean;
  named: boolean;
  brands?: string[] | null;
  citations?: Citation[] | null;
  /** Where the answer puts the client (18 Nov 2026, migration 20261118010000): its place, of how many named. */
  list_pos?: number | null;
  list_of?: number | null;
  /** A comparison answer's verdict: who it recommends, and the rival's name when it is not the client. */
  verdict?: "client" | "neutral" | "rival" | null;
  verdict_rival?: string | null;
};
/** keyword_footprints.rows: k keyword, p position, u url, v volume, i intent. */
export type FootRow = { k: string; p: number | null; u: string | null; v: number | null; i?: string | null };
export type RawOpportunity = {
  id?: string;
  cluster_id: string | null;
  lens: string;
  url: string;
  domain: string;
  title: string | null;
  route: string | null;
  status: string;
  evidence: { engines?: string[]; answers?: number; competitors?: string[]; last_cited?: string; prompt_count?: number } | null;
  url_key?: string;
  /** Competitors the page's own read found on it (5 Nov 2026); null when it was not read, or not read cleanly. */
  on_page?: string[] | null;
};
export type RawPlacement = {
  id: string;
  /** Drawn on a demo link only, and labelled there: no such placement exists. */
  sample?: boolean;
  cluster_id: string;
  kind: "guest_post" | "link_insertion" | "on_site" | "coverage";
  url: string;
  domain: string;
  status: "pitched" | "writing" | "scheduled" | "live" | "removed";
  scheduled_on: Day | null;
  live_on: Day | null;
  anchor_text: string | null;
};
/**
 * A placement written and waiting to publish (placements_in_progress, 14 Nov 2026): its title, the keyword it supports
 * and the month it is expected; once booked with the publisher, the publisher's site (Danny, 14 Nov). Never a price, DR
 * or the vendor it was ordered through.
 */
export type RawInProgress = { id: string; cluster_id: string | null; title: string; keyword: string | null; expected_month: Day | null; stage: string; booked?: boolean; site?: string | null };
/** A placement's kind as a customer reads it (14 Nov 2026: "placements", never "guest posts"). */
export const PLACEMENT_KIND_LABEL: Record<RawPlacement["kind"], string> = { guest_post: "Placement", link_insertion: "Link insertion", on_site: "On your site", coverage: "Coverage" };
export type Provider = "ga4" | "gsc" | "bing";
export type RawConnection = {
  provider: Provider;
  status: string;
  property: string | null;
  requested_at: string | null;
  connected_at: string | null;
  last_synced_at: string | null;
  /** 16 Nov 2026 (20261116000000): windsor or google (direct, google.ts); Search Console's access level; the property's name. */
  via?: "windsor" | "google";
  permission?: string | null;
  property_name?: string | null;
  backfilled_at?: string | null;
  error?: string | null;
  /** 17 Nov 2026 (20261117000000): oauth (the customer signed in with Google) or service_account, and who granted it. */
  auth?: "oauth" | "service_account" | null;
  google_email?: string | null;
  /** The connecting Google account is a Nomada address: the page says "via Nomada" and carries no address (29 Nov 2026). */
  by_nomada?: boolean;
};
export type RawConsoleRow = { provider: "gsc" | "bing"; query: string; page?: string; clicks: number; impressions: number; ctr: number | null; position: number | null; period_end: Day };

export type Raw = {
  client: RawClient;
  role: string;
  today: Day;
  clusters: RawCluster[];
  groups: RawGroup[];
  keywords: RawKeyword[];
  prompts: RawPrompt[];
  runs: RawRun[];
  serp: RawSerp[];
  answers: RawAnswer[];
  footprint: { pulled_on: Day; rows: FootRow[] } | null;
  opportunities: RawOpportunity[];
  placements: RawPlacement[];
  /** Placements in progress (14 Nov 2026). Absent on a snapshot or demo, and empty until 20261114000000 is applied. */
  inProgress?: RawInProgress[];
  connections: RawConnection[];
  consoleRows: RawConsoleRow[];
  /** False until 20261017000000 is applied: no groups table, no group_id columns. Groups are then read-only and empty. */
  groupsReady: boolean;
  /** Live key pages (DIY P8), for each cluster's target page (target.ts). Absent on a snapshot taken before 18 Oct 2026. */
  keyPages?: KeyPageRow[];
  /** Recorded since-we-started positions (keyword_baselines, mirrored from the hub): one replaces the keyword's first tracked reading. */
  baselines?: RawBaseline[];
  /** Active map pack grids (lib/local, 22 Oct 2026). Absent on a snapshot or demo, which then has no Map pack page. */
  localGrids?: number;
  /** The pending swap and open add-to-plan requests (plan-change.ts, 7 Nov 2026). Absent on a snapshot or demo. */
  planRequests?: PlanRequests;
};

export type PlanSwap = { id: string; from_cluster_id: string; to_cluster_id: string; effective_on: Day; status: string; requested_by: string; created_at: string };
export type PlanUpgrade = {
  id: string;
  cluster_id: string | null;
  keyword: string | null;
  /** Minor units a month, as Stripe; null when the price is a call. */
  price_amount: number | null;
  currency: "usd" | "gbp" | null;
  price_source: "sector" | "order" | "call" | null;
  status: string;
  requested_by: string;
  created_at: string;
};
export type PlanRequests = { swap: PlanSwap | null; upgrades: PlanUpgrade[] };

// ---------------------------------------------------------------- derived

export type Allowance = { used: number; limit: number };
export type Allowances = { clusters: Allowance; prompts: Allowance; keywords: Allowance };

/** `from`/`to`: the days the figure covers (a 28-day window ending at the console's latest period), so a position shown from Search Console says which days it averages. */
export type ConsoleFig = { clicks: number; impr: number; ctr: number; pos: number | null; from?: Day; to?: Day };

export type KeywordView = {
  id: string | null;
  keyword: string;
  volume: number | null;
  /** tracked: checked daily, counts against the plan. footprint: from the monthly ranking snapshot, free. */
  src: "tracked" | "footprint";
  pos: number | null;
  /** Tracked keywords: read at least once in the window, and the latest reading's sources disagreed (crosscheck.ts). */
  read?: boolean;
  varies?: boolean;
  /** 27 Nov 2026: the keyword was read on an earlier day but not on the client's latest run, so today's read failed. `readOn` is the day it was last read. */
  stale?: boolean;
  readOn?: Day | null;
  /** The place its latest reading was made for ("York"), null for the whole country. */
  place?: string | null;
  /** Its latest reading's AI Overview: shown, and naming the client. Null before the column existed. */
  aio?: { shown: boolean; named: boolean } | null;
  /** Third-party pages in the top 10 that name the client (a directory listing): visibility that is not the client's own position. */
  listed?: ListedHit[];
  change: number | null;
  url: string | null;
  hist: [Day, number | null][];
  console: { gsc: ConsoleFig | null; bing: ConsoleFig | null };
  addedOn: Day | null;
  /** Google ranked a different page of the site for it in the last 14 days (model.ts pageChangeOf). */
  pageChange: { from: string; to: string; on: Day } | null;
  /** The page ranking for it is the homepage. */
  homepage: boolean;
  /** 18 Oct 2026 (brief 2c): a tracked keyword's form, the primary a plural/singular pairs with, and a primary's suggested other form when it has none live. */
  form?: "primary" | "plural" | "singular";
  pairOf?: string | null;
  suggestPair?: string | null;
};

export type PromptView = {
  id: string;
  text: string;
  angle: string | null;
  addedOn: Day;
  /** The prompt's tier (tracking/prompt-tiers.ts): 2 to 4 are Growth prompts, reported apart from the core. */
  tier: number;
  /** list, comparison or other (tracking/prompt-type.ts). */
  ptype: "list" | "comparison" | "other";
  /** On the latest reading: the client's best place across engines and of how many, and on how many engines first. */
  place: { best: number; of: number; first: number; placed: number } | null;
  /** A comparison prompt's latest verdicts across engines, with the rival named most. */
  verdicts: { client: number; neutral: number; rival: number; rivalName: string | null } | null;
  measured: boolean;
  /** Named / answered across engines on the latest reading, 0..1, or null before the first. */
  rate: number | null;
  /** One cell per engine on the latest reading: named, not named, no answer, or not read. */
  cells: Partial<Record<Engine, "named" | "missed" | "none" | null>>;
  /** Engine x day verdicts, oldest first, for the strip. */
  days: Partial<Record<Engine, ("named" | "missed" | "none" | null)[]>>;
};

export type GroupView = {
  id: string | null;
  name: string;
  note: string | null;
  terms: string[];
  keywords: KeywordView[];
  prompts: PromptView[];
  discovered: { gsc: (ConsoleFig & { q: string })[]; bing: (ConsoleFig & { q: string })[] };
};

export type ClusterView = {
  id: string;
  name: string;
  tier: string;
  startedOn: Day;
  headKeyword: string | null;
  /** Picked for the buyer at signup (keyword "starter", starter.ts): the board says so and that it is theirs to change. */
  suggested: boolean;
  /** The page a person chose for this cluster (target.ts); null until one is set. */
  target: string | null;
  headVolume: number | null;
  headPos: number | null;
  /** Whether the head keyword has a reading, and whether our two sources disagreed on it (lib/tracking/crosscheck.ts). */
  headRead: boolean;
  /** 27 Nov 2026: the head keyword was last read before the latest run (today's read failed), and on which day. */
  headStale: boolean;
  headReadOn: Day | null;
  headVaries: boolean;
  /** Search Console's figure for the head keyword (16 Nov 2026): the fallback when its live read fails or disagrees. */
  headGsc: ConsoleFig | null;
  headChange: number | null;
  rate: number | null;
  rateTrend: (number | null)[];
  groups: GroupView[];
  /** Keywords and prompts with no group: the cluster's own. */
  own: GroupView;
  trackedKeywords: number;
  prompts: number;
  placements: RawPlacement[];
  /** Written and waiting to publish on this cluster (placements_in_progress), title and expected month only. */
  inProgress: RawInProgress[];
  /** Worked by us on the client's plan (tracked_clusters.tier is a paid tier), not only tracked. */
  managed: boolean;
  /** The cluster keyword's first position held, and the cluster's first naming rate, for "since we started". */
  startPos: number | null;
  /** The day startPos is for when a recorded baseline gave it (keyword_baselines), else null: the dashboard then says "7 on 1 Nov". */
  startPosOn: Day | null;
  startRate: number | null;
  /** Answers in the last 7 readings citing a page one of this cluster's live placements is on. */
  placementCitations: number;
};

export type RawBaseline = { keyword: string; position: number | null; on_date: Day };

export type Workspace = {
  client: RawClient;
  role: string;
  canWrite: boolean;
  today: Day;
  engines: Engine[];
  dates: Day[];
  lastRun: RawRun | null;
  allowances: Allowances;
  clusters: ClusterView[];
  /** Prompts and keywords on no cluster (admin-made, still read daily). */
  loose: { prompts: PromptView[]; keywords: KeywordView[] };
  rate: number | null;
  rateTrend: (number | null)[];
  /** The last 7 readings, across live prompts: answers given, answers naming the client, answers citing its site. */
  window: { readings: number; answers: number; named: number; cited: number };
  /**
   * Growth prompts (18 Nov 2026, playbook rule 5): the broader tiers 2 to 4, added once the narrow prompts are won.
   * They start low, so `rate`, `rateTrend`, `window` and every cluster's rate are worked out over the core (tier 1)
   * prompts only, and these are reported apart: month 2 reads as expansion, not a drop.
   */
  growth: { prompts: PromptView[]; rate: number | null; rateTrend: (number | null)[]; answers: number; named: number };
  /**
   * Where the client sits on the latest reading, over the core prompts (18 Nov 2026, Danny: "make it clear whether the
   * client is being recognised as the best or not"): of the answers given, how many put it first and in the top 3, and
   * its average place where it is named in a ranked list.
   */
  place: { answered: number; first: number; top3: number; avg: number | null; firstRate: number | null };
  brands: { name: string; answers: number; you: boolean }[];
  sources: { domain: string; answers: number; urls: number; you: boolean; engines: Engine[] }[];
  opportunities: RawOpportunity[];
  connections: Partial<Record<Provider, RawConnection>>;
  consoleLive: { gsc: boolean; bing: boolean };
  footprintOn: Day | null;
  groupsReady: boolean;
  /** Active map pack grids: the nav shows "Map pack" when there is one. */
  localGrids?: number;
};
