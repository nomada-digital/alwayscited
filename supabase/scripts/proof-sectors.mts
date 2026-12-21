/**
 * The sector audit (Danny, 20 Dec 2026): "Sectors your work proves but your site doesn't say". Operator script, run by hand
 * with the service seat; it is not a route and nothing a visitor can reach starts it.
 *
 *   set -a; . ~/.nomada/env; set +a
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON supabase/scripts/proof-sectors.mts <slug> [--write]
 *
 * It reads the client's latest proof audit (items, gaps, the pages the audit read), asks Claude Sonnet which sector each
 * piece of proof's own client is in (B2C: which customer type or use), checks whether the site already says it, reads the
 * monthly Google searches for the best "[service] for [sector]" phrasing in the customer's market from the same keyword
 * volume source the app uses (keywordVolumeRequest, one task), and applies the rule in src/lib/proof/rules.ts.
 *
 * Without --write it prints and stores nothing (and saves what it found to /tmp/proof-sectors-<slug>.json). With --write it
 * APPENDS one set of proof_sectors rows under the audit with a new run_at; with --apply it appends exactly the rows saved
 * by an earlier dry run, so what was reviewed is what is stored. Nothing is updated or deleted, and an earlier run stays
 * for history.
 *
 * Nothing is invented: the model may only name a sector it can back with a phrase copied from the item's own text (the
 * phrase must appear in that text or the sector is dropped); a claim needs the sector's name in a page's title, heading or
 * a "for <sector>" phrase on a service page, read from the live page; a volume is whatever the keyword source returned,
 * and "no volume data" (null) when it returned none.
 */
import Anthropic from "@anthropic-ai/sdk";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { MARKETS } from "../../src/lib/scan/domain.ts";
import { keywordForm, keywordVolumeRequest, keywordVolumes } from "../../src/lib/scan/dataforseo-request.ts";
import { phraseLadder, type Rung } from "../../src/lib/proof/sector-phrases.ts";
import { type Judge, type MeaningContext, contentWords, pickMeaningful, storedMeaningful } from "../../src/lib/proof/sector-meaning.ts";
import { type ItemRow, SECTOR_MIN_PROOF, SECTOR_STRONG_PROOF, isStrong, sectorRecommendation, volumeLabel } from "../../src/lib/proof/rules.ts";

const REF = "bhvjmlrekrwlrabpysja";
const MODEL = "claude-sonnet-5-5";
const UA = "alwayscited-proof-audit/1.0 (+https://alwayscited.com)";

const [slug, ...flags] = process.argv.slice(2);
const WRITE = flags.includes("--write");
const APPLY = flags.includes("--apply");
if (!slug) throw new Error("usage: proof-sectors.mts <slug> [--write | --apply]");

const sql = (q: string) => JSON.parse(execFileSync("supabase", ["db", "query", "--linked", "--project-ref", REF, "-o", "json", q], { encoding: "utf8", maxBuffer: 1 << 28 }).replace(/^[^{]*/, "").replace(/\n\}\n[\s\S]*$/, "\n}")) as { rows: Record<string, unknown>[] };
const lit = (v: unknown): string => (v === null || v === undefined ? "null" : typeof v === "boolean" || typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

// ---------- reading ----------
const strip = (h: string) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<svg[\s\S]*?<\/svg>|<!--[\s\S]*?-->/gi, " ");
const textOf = (h: string) => h.replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/blockquote)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&pound;/g, "£").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
const norm = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/&amp;/g, "&").replace(/[^a-z0-9£%&' ]+/g, " ").replace(/\s+/g, " ").trim();
const key = (u: string) => { try { const x = new URL(u); x.hash = ""; x.search = ""; return (x.origin + x.pathname).replace(/\/+$/, "").replace("://www.", "://").toLowerCase(); } catch { return u; } };

const cache = new Map<string, { url: string; html: string } | null>();
async function get(url: string): Promise<{ url: string; html: string } | null> {
  const k = key(url);
  if (cache.has(k)) return cache.get(k)!;
  let out: { url: string; html: string } | null = null;
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xml" }, redirect: "follow", signal: AbortSignal.timeout(12000) });
    if (r.ok) out = { url: r.url, html: (await r.text()).slice(0, 1_500_000) };
  } catch { /* unreadable page: treated as not read */ }
  cache.set(k, out);
  return out;
}
async function sitemapUrls(origin: string): Promise<string[]> {
  const seen = new Set<string>(); const out: string[] = [];
  const queue = [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`];
  for (let i = 0; i < queue.length && i < 12; i++) {
    const r = await get(queue[i]!); if (!r) continue;
    for (const m of r.html.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
      const u = m[1]!.replace(/&amp;/g, "&");
      if (/\.xml(\.gz)?$/i.test(u)) { if (!seen.has(u)) { seen.add(u); queue.push(u); } } else out.push(u);
    }
  }
  return [...new Set(out)].slice(0, 1500);
}
async function pool<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; out[k] = await f(xs[k]!); } }));
  return out;
}

// ---------- model ----------
const ai = new Anthropic();
let calls = 0;
async function ask(system: string, user: string, max = 8000): Promise<unknown> {
  calls++;
  const r = await ai.messages.create({ model: MODEL, max_tokens: max, system, messages: [{ role: "user", content: user }] });
  if (r.stop_reason === "max_tokens") throw new Error("truncated");
  const t = r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  const start = t.indexOf("{");
  if (start < 0) throw new Error("no json");
  // The first balanced object: the model sometimes adds a sentence, even one with braces, after the JSON.
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i]!;
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === "{") depth++; else if (c === "}" && --depth === 0) return JSON.parse(t.slice(start, i + 1));
  }
  throw new Error("no json");
}

// ---------- the client and its latest audit ----------
const cd = sql(`select id, domain, brand_name, business_type, market from client_domains where slug = '${slug.replace(/[^a-z0-9-]/g, "")}'`).rows[0];
if (!cd) throw new Error(`no client ${slug}`);
const clientId = cd.id as string; const domain = cd.domain as string; const b2c = cd.business_type === "b2c"; const market = (cd.market as string) in MARKETS ? (cd.market as keyof typeof MARKETS) : "UK";
const audit = sql(`select id, summary from proof_audits where client_domain_id = '${clientId}' order by run_at desc limit 1`).rows[0];
if (!audit) throw new Error("no proof audit yet: run proof-audit.mts first");
const auditId = audit.id as string;
const items = sql(`select id, audit_id, kind, title, quote, person, role, organisation, url, own_page, problem_first, has_numbers, named_quote, linked_from_service, linked_from, services, evidence, override from proof_items where audit_id = '${auditId}' order by kind, title`).rows as unknown as ItemRow[];
const gaps = sql(`select label, kind, sold_on_url from proof_gaps where audit_id = '${auditId}'`).rows as { label: string; kind: "service" | "sector"; sold_on_url: string | null }[];
const auditPages = ((audit.summary as { pages?: string[] })?.pages ?? []);
console.log(`${slug}: ${items.length} proof items, ${gaps.length} services/sectors, ${b2c ? "B2C" : "B2B"}, market ${market}`);
if (!items.length) { console.log("  no proof items: nothing to group"); process.exit(0); }

type Stored = { sector: string; proof_item_ids: string[]; claimed: boolean; claimed_url: string | null; search_term: string | null; volume: number | null; volume_source: string | null; recommendation: string; detail: Record<string, unknown> };
function store(rows: Stored[]) {
  if (!rows.length) { console.log("  nothing to store"); return; }
  const runAt = new Date().toISOString();
  const parts = rows.map((r) => `insert into proof_sectors (id, audit_id, client_domain_id, run_at, sector, proof_item_ids, claimed, claimed_url, search_term, volume, volume_source, recommendation, detail) values (${[lit(randomUUID()), lit(auditId), lit(clientId), lit(runAt), lit(r.sector), `array[${r.proof_item_ids.map(lit).join(",")}]::uuid[]`, lit(r.claimed), lit(r.claimed_url), lit(r.search_term), lit(r.volume), lit(r.volume_source), lit(r.recommendation), `${lit(JSON.stringify(r.detail))}::jsonb`].join(", ")});`);
  const f = `/tmp/proof-sectors-${slug}.sql`; writeFileSync(f, parts.join("\n"));
  execFileSync("supabase", ["db", "query", "--linked", "--project-ref", REF, "-f", f], { encoding: "utf8" });
  console.log(`  stored ${rows.length} rows at ${runAt}`);
}
if (APPLY) {
  const saved = JSON.parse(readFileSync(`/tmp/proof-sectors-${slug}.json`, "utf8")) as { auditId: string; rows: Stored[] };
  if (saved.auditId !== auditId) throw new Error("the saved run is for an older audit: run it again without --apply");
  store(saved.rows);
  process.exit(0);
}

// ---------- 1. the sector of each piece of proof's own client ----------
const SYS_ONE = b2c
  ? `You read reviews and customer stories for a consumer business and say which CUSTOMER TYPE or USE each one is about (for example "first-time holiday home buyers", "families with young children", "retired couples"). Use only what the text says. Return JSON only: {"items":[{"id":string,"sector":string|null,"basis":string|null}]}. sector is a short lower-case plural noun phrase (2-5 words) naming who the customer is or what they used it for. basis is a short phrase (max 120 chars) COPIED VERBATIM from that item's text that shows it. If the text does not say, return null for both. Never guess from a name.`
  : `You read case studies and testimonials for a B2B business and say which SECTOR or INDUSTRY the business's own CLIENT in each story is in (the client who is quoted or whose project it is, not the business itself). Use only what the text says. A line "SITE SECTOR TAGS" is a sector the business's own site lists that an earlier read tied to this item: use it when the rest of the text does not contradict it. Return JSON only: {"items":[{"id":string,"sector":string|null,"basis":string|null}]}. sector is a short lower-case plural noun phrase (1-4 words) as a buyer would search it, for example "multi academy trusts", "hospitals", "luxury retail", "law firms". basis is a short phrase (max 120 chars) COPIED VERBATIM from that item's text that shows it (a client name that states the sector counts, e.g. "Oxford University Hospitals NHS Foundation Trust"). If the text does not say, or the client is anonymous with no sector given, return null for both. Never guess from a brand name alone.`;

const text = new Map<string, string>();
await pool(items.filter((i) => i.own_page && i.url), 6, async (i) => {
  const r = await get(i.url!);
  if (r) text.set(i.id, textOf(strip(r.html)).slice(0, 2600));
});
const own = (i: ItemRow) => [i.title, i.quote, i.person, i.role, i.organisation].filter(Boolean).join(" | ");
// The first audit already tied some pieces of proof to a sector the site itself lists (services of kind sector): that tag is
// evidence read from the site, so it goes in the item's text and can be the basis for a sector.
const sectorLabels = new Set(gaps.filter((g) => g.kind === "sector").map((g) => g.label));
const tags = (i: ItemRow) => (i.services ?? []).filter((s) => sectorLabels.has(s));
const ctx = (i: ItemRow) => `${own(i)}${tags(i).length ? `\nSITE SECTOR TAGS: ${tags(i).join("; ")}` : ""}${text.get(i.id) ? `\nPAGE TEXT: ${text.get(i.id)}` : ""}`;

type One = { id: string; sector: string | null; basis: string | null };
const bad = (s: string | null | undefined) => !s || /^(null|n\/a|none|unknown)$/i.test(s.trim());
const batches: ItemRow[][] = [];
for (let i = 0; i < items.length; i += 12) batches.push(items.slice(i, i + 12));
const ones = (await pool(batches, 3, async (b) => {
  const user = b.map((i) => `=== ITEM ${i.id}\nKIND: ${i.kind}\n${ctx(i)}`).join("\n\n");
  try { return ((await ask(SYS_ONE, user)) as { items: One[] }).items ?? []; } catch (e) { console.error(`  batch skipped: ${(e as Error).message}`); return [] as One[]; }
})).flat();
const byId = new Map(items.map((i) => [i.id, i]));
const labelled = ones.flatMap((o) => {
  const i = byId.get(o.id); if (!i || bad(o.sector) || bad(o.basis)) return [];
  if (!norm(ctx(i)).includes(norm(o.basis!))) return []; // the phrase must be in the item's own text, or the sector is dropped
  return [{ id: i.id, label: o.sector!.trim().toLowerCase(), basis: o.basis!.trim() }];
});
console.log(`  ${labelled.length} of ${items.length} pieces of proof name a ${b2c ? "customer type or use" : "sector"}`);

// ---------- 2. group into sectors, choose the service and the candidate searches ----------
const services = gaps.filter((g) => g.kind === "service").map((g) => g.label);
const labelCounts = new Map<string, string[]>();
for (const l of labelled) labelCounts.set(l.label, [...(labelCounts.get(l.label) ?? []), l.id]);
type Group = { umbrella?: boolean; sector: string; aliases: string[]; labels: string[]; service: string | null; sector_terms: string[]; service_terms: string[]; nouns: string[]; ladder: Rung[] };
const SYS_GROUP = `You group sector labels for a business and choose the searches a buyer would type. Return JSON only: {"sectors":[{"umbrella":boolean (true only when this sector is simply who the business sells to overall, so its whole site already says it, for example "charities" for a charity volunteer software company),"sector":string (the canonical short lower-case plural name, as a buyer searches it),"aliases":string[] (other names for the same sector, max 6, each at least 4 characters: abbreviations buyers use, the short core name with generic words dropped such as "animal welfare" for "animal welfare charities", and the broader parent sector a page for the parent would naturally cover, such as "hospices" for "children's hospices"),"labels":string[] (the input labels this sector merges, copied exactly),"service":string|null (ONE entry copied exactly from the SERVICE LIST: the service the proof for that sector is about, judged from proof_services and the wording of the examples (for example "was recruited" or "found us a" means a recruitment service; "built our site" a web service), not the entry that merely shares a word with the sector; null if none fits),"sector_terms":string[] (1 to 3 short ways a buyer says the sector, shortest first, 1-2 words each: the core name with generic words dropped, such as "saas" for "saas companies", then the full name),"service_terms":string[] (2 or 3 short ways a buyer says the service, the likeliest search first, 1-2 words each: the head term such as "ppc" or "recruitment", then a plain form such as "ppc agency" or "ppc management"; no sector words in them),"nouns":string[] (1 or 2 plain names for what the business is, the likeliest search first, 1-2 words: "agency", "marketing agency", "software"; no sector words)}]}.
Rules: merge labels that mean the same thing; keep sectors that are genuinely different apart (for example multi academy trusts and local authority maintained schools are different sectors). Every label goes in exactly one sector. Never invent a sector with no label behind it. Every service term and noun must name what the business actually sells, using its own product or service word (for example "volunteer management", "volunteer software", "recruitment agency", "ppc"), never a bare generic word that would match any software or any activity ("software", "onboarding", "scheduling", "platform", "solutions" alone). Keep every term short: buyers search in 2 or 3 words. Never write a full search phrase, only the parts; the phrases are built from them.`;
let groups: Group[] = [];
try {
  const g = (await ask(SYS_GROUP, `BUSINESS: ${cd.brand_name ?? domain} (${domain}), ${b2c ? "sells to consumers" : "sells to businesses"}\nSERVICE LIST: ${JSON.stringify(services)}\nLABELS (with what the proof for each is about): ${JSON.stringify([...labelCounts].map(([l, ids]) => ({ label: l, items: ids.length, proof_services: [...new Set(ids.flatMap((id) => (byId.get(id)?.services ?? []).filter((x) => !sectorLabels.has(x))))], examples: ids.slice(0, 3).map((id) => own(byId.get(id)!).slice(0, 170)) })))}`)) as { sectors: Group[] };
  groups = (g.sectors ?? []).filter((x) => !bad(x.sector)).slice(0, 16);
} catch (e) { throw new Error(`grouping failed: ${(e as Error).message}`); }
const known = new Set([...labelCounts.keys()]);
for (const g of groups) { g.labels = (g.labels ?? []).filter((l) => known.has(l)); g.aliases = [...new Set([g.sector, ...(g.aliases ?? [])].map((a) => a.toLowerCase().trim()).filter((a) => a.length >= 4))]; g.service = g.service && services.includes(g.service) ? g.service : null; g.sector_terms = g.sector_terms ?? []; g.service_terms = g.service_terms ?? []; g.nouns = g.nouns ?? []; g.ladder = phraseLadder({ sectors: [...g.sector_terms, g.sector], services: g.service_terms, nouns: g.nouns }); }
// The service word the client's other sectors use ("recruitment") belongs on every sector's ladder too: a sector's own list can
// miss the plain head term that buyers type ("family office recruitment"). The two commonest first terms are added to each.
const headCounts = new Map<string, number>();
for (const g of groups) { const h = g.service_terms[0]?.toLowerCase().trim(); if (h) headCounts.set(h, (headCounts.get(h) ?? 0) + 1); }
const heads = [...headCounts].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([h]) => h);
// And the one word that runs through most of the client's service wording ("recruitment"), when several terms share it.
const wordCounts = new Map<string, number>();
for (const t of [...services, ...groups.flatMap((g) => g.service_terms)]) for (const w of new Set(contentWords([t]))) wordCounts.set(w, (wordCounts.get(w) ?? 0) + 1);
const topWord = [...wordCounts].sort((a, b) => b[1] - a[1])[0];
if (topWord && topWord[1] >= 3 && !heads.includes(topWord[0])) heads.push(topWord[0]);
for (const g of groups) { g.service_terms = [...new Set([...g.service_terms, ...heads])]; g.ladder = phraseLadder({ sectors: [...g.sector_terms, g.sector], services: g.service_terms, nouns: g.nouns }); }
const dropped = groups.filter((g) => g.umbrella).map((g) => g.sector);
if (dropped.length) console.log(`  left out as the whole market, not a sector: ${dropped.join("; ")}`);
const placed = groups.filter((g) => g.labels.length && !g.umbrella);
console.log(`  ${placed.length} sectors: ${placed.map((g) => g.sector).join("; ")}`);

// ---------- 3. volumes: the app's own keyword volume source, one task ----------
const dfs = process.env.DFS;
const allTerms = [...new Set(placed.flatMap((g) => g.ladder.map((r) => keywordForm(r.phrase))))];
const volumes = new Map<string, number | null>();
let cost = 0;
if (allTerms.length) {
  if (!dfs) throw new Error("DFS is not set (source ~/.nomada/env)");
  const { path, body } = keywordVolumeRequest(allTerms, market);
  const r = await fetch(`https://api.dataforseo.com${path}`, { method: "POST", headers: { authorization: `Basic ${dfs}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(70_000) });
  const j = (await r.json()) as { status_code?: number; tasks?: { status_code?: number; cost?: number; result?: { keyword?: string; search_volume?: number | null }[] }[] };
  const task = j.tasks?.[0];
  if (!r.ok || task?.status_code !== 20000) throw new Error(`volume read failed: ${r.status} ${j.status_code} ${task?.status_code}`);
  for (const [k, v] of keywordVolumes(task as never)) volumes.set(k, v);
  cost = Number(task.cost) || 0;
}
const today = new Date().toISOString().slice(0, 10);
const VOLUME_SOURCE = `google_ads_search_volume:${market}:${today}`;

// ---------- 4. does the site already say it? ----------
const origin = (() => { try { return new URL((cache.get(key(`https://${domain}`)) ?? { url: `https://${domain}` }).url).origin; } catch { return `https://${domain}`; } })();
const homeR = (await get(`https://${domain}`)) ?? (await get(`https://www.${domain}`));
const siteOrigin = homeR ? new URL(homeR.url).origin : origin;
const sm = await sitemapUrls(siteOrigin);
const urlPool = [...new Set([...sm, ...auditPages, ...gaps.map((g) => g.sold_on_url).filter((u): u is string => !!u)])].filter((u) => key(u).startsWith(key(siteOrigin)));
const servicePageKeys = new Set(gaps.filter((g) => g.kind === "service" && g.sold_on_url).map((g) => key(g.sold_on_url!)));
const NOT_SECTOR_PAGE = /(case-stud|testimonial|review|\/vacanc|\/jobs?\/|\/blog|\/news|\/knowledge|\/resources?|\/guides?|\/articles?|\/whitepapers?|\/webinars?|\/insights|\/press|\/careers|\/jobs|privacy|terms|cookie|\.(pdf|jpg|png)$|\/tag\/|\/category\/|\/author\/)/i;
const pathTokens = (u: string) => { try { return norm(new URL(u).pathname.replace(/[-_/]+/g, " ")); } catch { return ""; } };
const isHome = (u: string) => { try { return new URL(u).pathname.replace(/\/+$/, "") === ""; } catch { return false; } };
const headOf = (h: string) => norm(`${h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""} ${[...h.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => textOf(m[1]!)).join(" ")}`);
// Light stemming so "hospices" finds "Hospice": a trailing s is dropped (ies -> y), nothing else.
const stem = (w: string) => (w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const stemmed = (s: string) => norm(s).split(" ").map(stem).join(" ");
const hasAlias = (t: string, aliases: string[]) => aliases.find((a) => (` ${stemmed(t)} `).includes(` ${stemmed(a)} `));

type Claim = { url: string; kind: "sector_page" | "service_page"; evidence: string };
async function claimFor(g: Group): Promise<Claim | null> {
  // a. a page of its own: the address names the sector and the page's title or heading does too
  // Pages under a sector hub (/sectors/, /industries/ ...) are all read, since a page's address can differ from its title.
  const SECTOR_HUB = /\/(sectors?|industr(y|ies)|who-we-(serve|work-with|help)|markets?|clients-we-serve)\//i;
  // A page the site sells a service on is a service page, whatever its title: it only claims a sector by saying "for <sector>" (step c).
  const shallow = (u: string) => new URL(u).pathname.split("/").filter(Boolean).length <= 3 && !NOT_SECTOR_PAGE.test(u) && !isHome(u) && !servicePageKeys.has(key(u));
  const cands = [...urlPool.filter((u) => shallow(u) && hasAlias(pathTokens(u), g.aliases)).sort((a, b) => a.length - b.length).slice(0, 4), ...urlPool.filter((u) => shallow(u) && SECTOR_HUB.test(new URL(u).pathname)).slice(0, 30)];
  for (const u of cands) {
    const r = await get(u); if (!r) continue;
    const a = hasAlias(headOf(r.html), g.aliases);
    if (a) return { url: r.url, kind: "sector_page", evidence: `address and title or heading name "${a}"` };
  }
  // b. a sector the site lists with its own address
  for (const s of gaps.filter((x) => x.kind === "sector" && x.sold_on_url && hasAlias(norm(x.label), g.aliases))) {
    const r = await get(s.sold_on_url!); if (!r) continue;
    const a = hasAlias(headOf(r.html), g.aliases);
    if (a && !NOT_SECTOR_PAGE.test(r.url) && !isHome(r.url) && !servicePageKeys.has(key(r.url))) return { url: r.url, kind: "sector_page", evidence: `listed as "${s.label}" and its title or heading names "${a}"` };
  }
  // c. a service page that clearly says "for <sector>" in its title, heading or opening
  for (const s of gaps.filter((x) => x.kind === "service" && x.sold_on_url)) {
    const r = await get(s.sold_on_url!); if (!r) continue;
    const head = `${headOf(r.html)} ${norm(textOf(strip(r.html)).slice(0, 1800))}`;
    const m = g.aliases.map((a) => ({ a, hit: new RegExp(`\\bfor (the )?${stemmed(a).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(stemmed(head)) })).find((x) => x.hit);
    if (m) return { url: r.url, kind: "service_page", evidence: `"${s.label}" page says "for ${m.a}"` };
  }
  return null;
}
const claims = await pool(placed, 3, claimFor);

// ---------- 5. the meaning check, then the rule ----------
// A phrase with volume is accepted only if it holds a word for the client's real service (its own service pages) and a word
// for the sector, and the model answers yes to "would someone looking to buy <service> for <sector> search <phrase>?"
// (src/lib/proof/sector-meaning.ts). A phrase that fails is stored with the reason and the walk moves down the ladder.
const clientServiceTerms = [...services, ...groups.flatMap((g) => [...g.service_terms])];
const judgeCache = new Map<string, { yes: boolean; why?: string }>();
const judge: Judge = async (question, ctx) => {
  const k = question;
  if (judgeCache.has(k)) return judgeCache.get(k)!;
  const r = (await ask(
    `You judge whether a search phrase fits what a business sells. The business is described below. Answer the question with JSON only: {"answer":"yes"|"no","why":string (one short sentence, at most 25 words)}. Say yes only if a person who wants to BUY or HIRE that service for that sector would genuinely type the phrase to find a supplier of it. Say no if the phrase is about something else (a different trade that shares a word, a job seeker looking for work, a person learning about the field, a different product) even though some of its words fit.`,
    `BUSINESS: ${ctx.business}\nITS SERVICES: ${JSON.stringify(services)}\n\n${question}`, 1500,
  )) as { answer?: string; why?: string };
  const out = { yes: String(r.answer ?? "").trim().toLowerCase().startsWith("y"), why: r.why };
  judgeCache.set(k, out);
  return out;
};
const rows = [];
for (const [k, g] of placed.entries()) {
  const ids = [...new Set(g.labels.flatMap((l) => labelCounts.get(l) ?? []))];
  const its = ids.map((id) => byId.get(id)!).filter(Boolean);
  const strong = its.filter(isStrong).length;
  const svcLabel = g.service ?? services[0] ?? g.service_terms[0] ?? "the service";
  const ctxM: MeaningContext = {
    business: `${cd.brand_name ?? domain} (${domain})`, service: svcLabel, sector: g.sector,
    serviceWords: contentWords([g.service, ...g.service_terms, ...clientServiceTerms]),
    sectorWords: contentWords([g.sector, ...g.sector_terms, ...g.aliases]),
  };
  // The shortest phrasing with real volume that also passes the meaning check wins; nothing tried is thrown away.
  const picked = await pickMeaningful(g.ladder, volumes, ctxM, judge);
  const best = storedMeaningful(picked);
  const claim = claims[k] ?? null;
  const recommendation = sectorRecommendation({ proofCount: ids.length, claimed: !!claim, volume: best.volume });
  const svcUrl = g.service ? gaps.find((x) => x.label === g.service)?.sold_on_url ?? null : null;
  rows.push({
    sector: g.sector, proof_item_ids: ids, strong, claimed: !!claim, claimed_url: claim?.url ?? null, search_term: best.term, volume: best.volume,
    volume_source: best.term ? VOLUME_SOURCE : null, recommendation, scored: picked.tried,
    detail: { phrase_ladder: picked.tried.map((t) => ({ phrase: t.phrase, volume: t.volume })), chosen_phrase: picked.chosen?.phrase ?? null, rejected_phrases: picked.rejected, service: g.service, service_url: svcUrl, market, claimed_kind: claim?.kind ?? null, claimed_evidence: claim?.evidence ?? null },
    basis: labelled.filter((l) => ids.includes(l.id)).map((l) => l.basis).slice(0, 4),
  });
}
rows.sort((a, b) => b.proof_item_ids.length - a.proof_item_ids.length);

console.log(`\n  rule: new page needs >= ${SECTOR_MIN_PROOF} pieces of proof and volume > 0 (${SECTOR_STRONG_PROOF}+ is a strong case); a claim means link to it. Volume read cost $${cost.toFixed(4)}.`);
for (const r of rows) console.log(`  - ${r.sector}: ${r.proof_item_ids.length} proof (${r.strong} strong) | claimed: ${r.claimed ? `${r.detail.claimed_kind} ${r.claimed_url}` : "no"} | ${r.search_term ?? "none found"}: ${r.search_term ? volumeLabel(r.volume) : "-"} | ${r.recommendation}\n      tried: ${r.detail.phrase_ladder.map((t) => `${t.phrase} (${t.volume ?? "-"})`).join(", ") || "none"}${r.detail.rejected_phrases.length ? `\n      rejected: ${r.detail.rejected_phrases.map((x) => `${x.phrase} (${x.volume}): ${x.reason}`).join(" | ")}` : ""}`);
writeFileSync(`/tmp/proof-sectors-${slug}.json`, JSON.stringify({ slug, auditId, market, cost, rows }, null, 1));

if (WRITE) store(rows);
