/**
 * The proof audit (Danny, 20 Dec 2026): reads one customer's public site and records how well it shows its experience.
 * Operator script, run by hand with the service seat: it is not a route and nothing a visitor can reach starts it.
 *
 *   set -a; . ~/.nomada/env; set +a
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON supabase/scripts/proof-audit.mts <slug> [--write]
 *
 * Without --write it prints what it found and stores nothing. With --write it appends one proof_audits row with its
 * proof_items and proof_gaps (never replacing an earlier run: the page shows the latest, older runs stay for history).
 *
 * It reads the sitemap and the pages that look like proof or services (plain public fetches, our own user agent, a size
 * cap, nothing run in a browser), then asks Claude Sonnet to classify each piece against the four checks. The model may
 * only copy from the page: every evidence snippet must appear verbatim in the page text or its tick is dropped, and a
 * number counts only when that snippet carries a digit. Links from service pages are found in the fetched HTML body
 * with the navigation, header, footer and aside blocks removed.
 */
import Anthropic from "@anthropic-ai/sdk";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { dedupeItems, roleIsNamed } from "../../src/lib/proof/rules.ts";

const REF = "bhvjmlrekrwlrabpysja";
const MODEL = "claude-sonnet-5-5";
const UA = "alwayscited-proof-audit/1.0 (+https://alwayscited.com)";
const MAX_PAGES = 60;

const [slug, ...flags] = process.argv.slice(2);
const WRITE = flags.includes("--write");
if (!slug) throw new Error("usage: proof-audit.mts <slug> [--write]");

const sql = (q: string) => JSON.parse(execFileSync("supabase", ["db", "query", "--linked", "--project-ref", REF, "-o", "json", q], { encoding: "utf8", maxBuffer: 1 << 28 }).replace(/^[^{]*/, "")) as { rows: Record<string, unknown>[] };
const lit = (v: unknown): string => (v === null || v === undefined ? "null" : typeof v === "boolean" ? String(v) : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const arr = (a: string[]) => `array[${a.map(lit).join(",")}]::text[]`;

// ---------- reading ----------
const strip = (h: string) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<svg[\s\S]*?<\/svg>|<!--[\s\S]*?-->/gi, " ");
const noChrome = (h: string) => strip(h).replace(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, " ");
const textOf = (h: string) => h.replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/blockquote)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&pound;/g, "£").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
const norm = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const key = (u: string) => { try { const x = new URL(u); x.hash = ""; x.search = ""; return (x.origin + x.pathname).replace(/\/+$/, "").replace("://www.", "://").toLowerCase(); } catch { return u; } };
const linksOf = (h: string, base: string) => [...h.matchAll(/<a\b[^>]*?href=["']([^"'#]+[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)].flatMap((m) => { try { return [{ href: new URL(m[1]!, base).toString(), text: textOf(m[2]!).slice(0, 80) }]; } catch { return []; } });

async function get(url: string): Promise<{ url: string; html: string } | null> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xml" }, redirect: "follow", signal: AbortSignal.timeout(12000) });
    if (!r.ok) return null;
    const html = (await r.text()).slice(0, 1_500_000);
    return { url: r.url, html };
  } catch { return null; }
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
  return [...new Set(out)].slice(0, 800);
}

const PROOF = /(case-stud|testimonial|review|our-work|\/work(\/|$)|success|stories|story|customer|client|results|portfolio|projects|feedback|praise|reference)/i;
const SKIP = /(privacy|terms|cookie|legal|login|sign-?in|cart|checkout|account|\/blog|\/news|\/insights|\/press|\/careers|\/jobs|\.(pdf|jpg|png)$|\/tag\/|\/category\/|\/author\/|policy|sitemap)/i;

async function pool<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; out[k] = await f(xs[k]!); } }));
  return out;
}

type Page = { url: string; title: string; body: string; text: string; links: { href: string; text: string }[]; role: "home" | "proof" | "service" };

// ---------- model ----------
const ai = new Anthropic();
let calls = 0;
async function ask(system: string, user: string, max = 8000): Promise<unknown> {
  calls++;
  const r = await ai.messages.create({ model: MODEL, max_tokens: max, system, messages: [{ role: "user", content: user }] });
  if (r.stop_reason === "max_tokens") throw new Error("truncated");
  const t = r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("no json");
  return JSON.parse(m[0]);
}

type RawItem = { kind: string; title: string | null; quote: string | null; person: string | null; role: string | null; organisation: string | null; page_url: string; page_is_dedicated: boolean; problem_first: boolean; problem_evidence: string | null; numbers_evidence: string | null; services: string[] };

const SYS_ITEMS = `You audit how well a business site shows its experience, for the people who run it. You are given page text. Find every case study, testimonial, review or customer story ON THE PAGES GIVEN (a case study page is one item; a page or section of quotes is one item per quote). Copy only what the text shows. Never invent or round a number, a name, a role or a quote.
Return JSON only: {"items":[{"kind":"case_study"|"testimonial"|"review","title":string|null,"quote":string|null (verbatim, max 300 chars),"person":string|null,"role":string|null,"organisation":string|null,"page_url":string (exactly one of the urls given),"page_is_dedicated":boolean (the page is about this one piece, not a list or the homepage),"problem_first":boolean,"problem_evidence":string|null,"numbers_evidence":string|null,"services":string[]}]}
Rules:
- problem_first is true only when the piece opens with the customer's own situation or problem, in their words or the buyer's, BEFORE the business's own story or praise of the business. A bare "great service, would recommend" quote is false. problem_evidence is the verbatim opening sentence(s) that show it (max 220 chars), else null.
- numbers_evidence is one verbatim sentence or phrase (max 220 chars) holding a sourced result figure: a time, percentage, money amount, or volume of something achieved. Not a phone number, address, year, or a count of the business's own staff. Null when there is none.
- Take person, role and organisation only from the text beside the quote or case study. Null when absent.
- services: pick from the SERVICE LIST given, the labels this piece is evidence for. Empty when none fit.
- Skip generic marketing copy that is not a named case study, quote or review. Skip navigation and footers.`;

const bad = (s: string | null | undefined) => !s || /^(null|n\/a|none|unknown)$/i.test(s.trim());

async function classify(batch: Page[], services: string[]): Promise<RawItem[]> {
  const user = `SERVICE LIST: ${JSON.stringify(services)}\n\n` + batch.map((p) => `=== PAGE ${p.url}\nTITLE: ${p.title}\n${p.text.slice(0, p.role === "home" ? 22000 : 6500)}`).join("\n\n");
  try {
    return ((await ask(SYS_ITEMS, user)) as { items: RawItem[] }).items ?? [];
  } catch (e) {
    if (batch.length > 1) { const h = Math.ceil(batch.length / 2); return [...(await classify(batch.slice(0, h), services)), ...(await classify(batch.slice(h), services))]; }
    console.error(`  skipped ${batch[0]!.url}: ${(e as Error).message}`); return [];
  }
}

// ---------- run ----------
const cd = sql(`select id, domain, brand_name, business_type, tier from client_domains where slug = '${slug.replace(/[^a-z0-9-]/g, "")}'`).rows[0];
if (!cd) throw new Error(`no client ${slug}`);
const clientId = cd.id as string; const domain = cd.domain as string;
const origin = `https://${domain}`;
console.log(`${slug}: reading ${domain}`);

const home = (await get(origin)) ?? (await get(`https://www.${domain}`));
if (!home) throw new Error("homepage not readable");
const homeOrigin = new URL(home.url).origin;
const sm = await sitemapUrls(homeOrigin);
const homeLinks = linksOf(strip(home.html), home.url).filter((l) => key(l.href).startsWith(key(homeOrigin)));
const pool0 = [...new Set([...sm, ...homeLinks.map((l) => l.href)].filter((u) => key(u).startsWith(key(homeOrigin)) && !SKIP.test(u)))];
const depth = (u: string) => new URL(u).pathname.split("/").filter(Boolean).length;
const proofUrls = pool0.filter((u) => PROOF.test(new URL(u).pathname)).sort((a, b) => depth(a) - depth(b)).slice(0, 42);
const proofKeys = new Set(proofUrls.map(key));
const serviceUrls = pool0.filter((u) => !proofKeys.has(key(u)) && key(u) !== key(home.url) && depth(u) >= 1 && depth(u) <= 2).sort((a, b) => depth(a) - depth(b)).slice(0, 16);
const todo = [...new Set([...proofUrls, ...serviceUrls])].slice(0, MAX_PAGES);

const fetched = (await pool(todo, 6, get)).filter((x): x is { url: string; html: string } => !!x);
const mk = (r: { url: string; html: string }, role: Page["role"]): Page => {
  const body = noChrome(r.html);
  const title = textOf(r.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").slice(0, 160);
  return { url: r.url, title, body, text: textOf(body), links: linksOf(body, r.url), role };
};
const pages: Page[] = [mk(home, "home"), ...fetched.map((r) => mk(r, proofKeys.has(key(r.url)) ? "proof" : "service"))].filter((p, i, all) => all.findIndex((q) => key(q.url) === key(p.url)) === i);
console.log(`  ${pages.length} pages read (${pages.filter((p) => p.role === "proof").length} proof, ${pages.filter((p) => p.role === "service").length} service)`);

// 1. services and sectors the site sells
const svcInput = `HOMEPAGE (${home.url})\n${pages[0]!.text.slice(0, 3500)}\n\nHOMEPAGE LINKS: ${JSON.stringify(homeLinks.slice(0, 60).map((l) => `${l.text} -> ${l.href}`))}\n\n` + pages.filter((p) => p.role === "service").map((p) => `=== ${p.url}\nTITLE: ${p.title}\n${p.text.slice(0, 1200)}`).join("\n\n");
const svc = (await ask(`You list what a business sells and who it sells to, from its own pages. Return JSON only: {"services":[{"label":string (2-6 words, plain, as the site names it),"kind":"service"|"sector","sold_on_url":string|null (one of the urls given)}]}. At most 14. A "sector" is an industry or audience the site says it serves; a "service" is something it does or sells. Only what the pages say. Prefer the site's own wording.`, svcInput, 3000)) as { services: { label: string; kind: "service" | "sector"; sold_on_url: string | null }[] };
const services = (svc.services ?? []).filter((s) => !bad(s.label)).slice(0, 14);
console.log(`  ${services.length} services/sectors: ${services.map((s) => s.label).join("; ")}`);

// 2. proof items: proof pages in batches, plus the homepage and service pages for quotes on them
const scan = pages.filter((p) => p.role === "proof");
const batches: Page[][] = [];
for (let i = 0; i < scan.length; i += 6) batches.push(scan.slice(i, i + 6));
batches.push([pages[0]!]);
batches.push(pages.filter((p) => p.role === "service").slice(0, 5));
batches.push(pages.filter((p) => p.role === "service").slice(5, 11));
const labels = services.map((s) => s.label);
const raw = (await pool(batches.filter((b) => b.length), 2, (b) => classify(b, labels))).flat();

const byUrl = new Map(pages.map((p) => [key(p.url), p]));
const has = (p: Page | undefined, s: string | null) => !!s && !!p && norm(p.text).includes(norm(s).slice(0, 160));
const serviceBodies = pages.filter((p) => p.role === "service");
const seen = new Set<string>();
const found = raw.flatMap((r) => {
  const p = byUrl.get(key(r.page_url)); if (!p || !["case_study", "testimonial", "review"].includes(r.kind)) return [];
  const quote = bad(r.quote) ? null : r.quote!.trim();
  if (quote && !has(p, quote)) return [];
  const dk = norm(quote ?? r.title ?? p.url).slice(0, 70) + "|" + (quote ? "" : key(p.url));
  if (seen.has(dk)) return []; seen.add(dk);
  const person = bad(r.person) ? null : r.person!.trim(); const role = bad(r.role) ? null : r.role!.trim(); const organisation = bad(r.organisation) ? null : r.organisation!.trim();
  const problemOk = r.problem_first && has(p, r.problem_evidence);
  const numOk = !!r.numbers_evidence && /\d/.test(r.numbers_evidence) && has(p, r.numbers_evidence);
  const own = r.page_is_dedicated && p.role !== "home" && depth(p.url) >= 2;
  const from = own ? serviceBodies.filter((s) => key(s.url) !== key(p.url) && s.links.some((l) => key(l.href) === key(p.url))).map((s) => s.url) : [];
  return [{
    kind: r.kind, title: bad(r.title) ? null : r.title!.trim().slice(0, 200), quote: quote?.slice(0, 400) ?? null, person, role, organisation,
    url: p.url, own_page: own, problem_first: problemOk, has_numbers: numOk, named_quote: (!!quote && !!person && !!(role || organisation)) || (roleIsNamed(slug) && !!role), linked_from_service: from.length > 0, linked_from: from,
    services: (r.services ?? []).filter((s) => labels.includes(s)),
    evidence: { ...(problemOk ? { problem_first: r.problem_evidence } : {}), ...(numOk ? { has_numbers: r.numbers_evidence } : {}), ...(quote && person ? { named_quote: [person, role, organisation].filter(Boolean).join(", ") } : {}), ...(from.length ? { linked_from_service: from[0] } : {}) },
  }];
});

// The same quote or story found twice counts once (Danny, 20 Dec 2026): by normalised quote, else title and address.
const items = dedupeItems(found.map((i) => ({ ...i, override: {} }))).map(({ override: _o, ...rest }) => { void _o; return rest; });
console.log(`  ${found.length - items.length} duplicate items dropped`);

const gaps = services.map((s) => ({ label: s.label, kind: s.kind === "sector" ? "sector" : "service", proof_count: items.filter((i) => i.services.includes(s.label)).length, sold_on_url: s.sold_on_url && byUrl.has(key(s.sold_on_url)) ? s.sold_on_url : null }));
const passAll = items.filter((i) => i.problem_first && i.has_numbers && i.named_quote && i.linked_from_service).length;
console.log(`  ${items.length} items, ${passAll} pass all four; named ${items.filter((i) => i.named_quote).length}, numbers ${items.filter((i) => i.has_numbers).length}, problem-first ${items.filter((i) => i.problem_first).length}, linked ${items.filter((i) => i.linked_from_service).length}, own page ${items.filter((i) => i.own_page).length}; zero-proof: ${gaps.filter((g) => g.proof_count === 0).map((g) => g.label).join("; ") || "none"}; model calls ${calls}`);
writeFileSync(`/tmp/proof-${slug}.json`, JSON.stringify({ items, gaps }, null, 1));

if (WRITE) {
  const audit = randomUUID();
  const summary = { model: MODEL, calls, pages: pages.map((p) => p.url), sitemap_urls: sm.length };
  const parts = [`insert into proof_audits (id, client_domain_id, source, pages_read, summary, created_by) values (${lit(audit)}, ${lit(clientId)}, 'auto', ${pages.length}, ${lit(JSON.stringify(summary))}::jsonb, 'proof-audit.mts');`];
  for (const i of items) parts.push(`insert into proof_items (audit_id, client_domain_id, kind, title, quote, person, role, organisation, url, own_page, problem_first, has_numbers, named_quote, linked_from_service, linked_from, services, evidence) values (${[lit(audit), lit(clientId), lit(i.kind), lit(i.title), lit(i.quote), lit(i.person), lit(i.role), lit(i.organisation), lit(i.url), lit(i.own_page), lit(i.problem_first), lit(i.has_numbers), lit(i.named_quote), lit(i.linked_from_service), arr(i.linked_from), arr(i.services), `${lit(JSON.stringify(i.evidence))}::jsonb`].join(", ")});`);
  for (const g of gaps) parts.push(`insert into proof_gaps (audit_id, client_domain_id, label, kind, proof_count, sold_on_url) values (${[lit(audit), lit(clientId), lit(g.label), lit(g.kind), lit(g.proof_count), lit(g.sold_on_url)].join(", ")});`);
  const f = `/tmp/proof-${slug}.sql`; writeFileSync(f, parts.join("\n"));
  execFileSync("supabase", ["db", "query", "--linked", "--project-ref", REF, "-f", f], { encoding: "utf8" });
  console.log(`  stored audit ${audit}`);
}
