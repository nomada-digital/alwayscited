/**
 * Has a suggestion been done? (Danny, 23 Dec 2026.) Each one stores what to look for (proof_actions.check_spec) and the
 * checker re-reads those pages and the sitemap. Pure apart from the reader handed in, so `node --test` runs it.
 *
 * The rules it keeps:
 *  - Done only when every part was found, each with its evidence (an address and a short snippet).
 *  - Some but not all found is In progress.
 *  - A page that could not be read changes nothing.
 *  - Anything a match cannot settle goes to staff ("looks done, please confirm") and does not change the customer's view.
 *  - A status set by staff always wins, and the checker never moves a status backwards.
 */
import type { CheckState, Evidence } from "./content.ts";
import { type Fetched, key, linksOf, noChrome, sitemapUrls, strip, textOf } from "./reader.ts";
import type { ActionStatus } from "./rules.ts";

type Base = { what: string; unsure?: boolean };
export type Rule = Base &
  (
    | { kind: "link"; from: string; to: string } // a link in the body text of `from` to a path matching `to`
    | { kind: "menu"; from: string; to: string } // a link in the header or navigation of `from`
    | { kind: "page"; path: string; not?: string[] } // a page at a matching path that was not there when this was written
    | { kind: "text"; url: string; match: string; where?: "title" | "h1" | "opening" | "body"; not?: string[] }
    | { kind: "absent"; url: string; match: string } // wording that should be gone
    | { kind: "person" } // nothing a read can settle
  );
export type CheckSpec = { rules: Rule[] };

export const SPEC_MAX_RULES = 12;

export type Outcome =
  | { result: "unreadable" } // nothing changes
  | { result: "manual" } // nothing here a read can look for
  | { result: "done" | "partial" | "none" | "looks_done"; evidence: Evidence[]; missing: string[] };

export type Reader = (url: string) => Promise<Fetched | null>;

const host = (u: string): string => { try { return new URL(u).host.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const pathOf = (u: string): string => { try { return new URL(u).pathname.replace(/\/+$/, "") || "/"; } catch { return ""; } };
const snip = (s: string): string => s.replace(/\s+/g, " ").trim().slice(0, 160);

function part(html: string, where: "title" | "h1" | "opening" | "body"): string {
  if (where === "title") return textOf(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const clean = strip(html);
  if (where === "h1") return textOf(clean.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  if (where === "opening") {
    const after = clean.slice(Math.max(0, clean.search(/<\/h1>/i)));
    const p = [...after.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => textOf(m[1]!)).find((t) => t.length > 40) ?? "";
    return p.split(/(?<=[.!?])\s/)[0] ?? "";
  }
  return textOf(noChrome(html));
}

/** Every read goes through here: the customer's own site only, so a stored rule cannot point the checker anywhere else. */
function ownSite(domain: string, read: Reader): Reader {
  const own = domain.replace(/^www\./, "").toLowerCase();
  const seen = new Map<string, Promise<Fetched | null>>();
  return (url) => {
    if (host(url) !== own) return Promise.resolve(null);
    if (!seen.has(url)) seen.set(url, read(url).then((r) => (r && host(r.url) === own ? r : null)));
    return seen.get(url)!;
  };
}

type Found = { found: Evidence } | { found: null } | "unreadable";

async function one(rule: Rule, domain: string, read: Reader): Promise<Found> {
  const say = (url: string, snippet: string): Found => ({ found: { what: rule.what, url, snippet: snip(snippet) || pathOf(url) } });
  if (rule.kind === "person") return { found: null };
  if (rule.kind === "page") {
    const origin = `https://${domain}`;
    const home = (await read(origin)) ?? (await read(`https://www.${domain.replace(/^www\./, "")}`));
    if (!home) return "unreadable";
    const listed = await sitemapUrls(new URL(home.url).origin, read);
    const all = [...listed, ...linksOf(strip(home.html), home.url).map((l) => l.href)].filter((u) => host(u) === host(home.url));
    const before = new Set((rule.not ?? []).map(key));
    const re = new RegExp(rule.path, "i");
    for (const u of all) {
      if (before.has(key(u)) || !re.test(pathOf(u))) continue;
      const page = await read(u);
      // listed but not there is not evidence
      if (page) return say(page.url, part(page.html, "title"));
    }
    return { found: null };
  }
  const url = rule.kind === "link" || rule.kind === "menu" ? rule.from : rule.url;
  const page = await read(url);
  if (!page) return "unreadable";
  if (rule.kind === "link" || rule.kind === "menu") {
    const html = rule.kind === "link" ? noChrome(page.html) : (strip(page.html).match(/<(nav|header)\b[\s\S]*?<\/\1>/gi) ?? []).join(" ");
    const re = new RegExp(rule.to, "i");
    const hit = linksOf(html, page.url).find((l) => host(l.href) === host(page.url) && key(l.href) !== key(page.url) && re.test(pathOf(l.href)));
    return hit ? say(page.url, `Links to ${pathOf(hit.href)}${hit.text ? `: ${hit.text}` : ""}`) : { found: null };
  }
  if (rule.kind === "absent") {
    const text = part(page.html, "body");
    // an empty read is not proof that the wording has gone
    if (text.length < 200) return "unreadable";
    return new RegExp(rule.match, "i").test(text) ? { found: null } : say(page.url, `No longer on the page: ${rule.match}`);
  }
  const text = part(page.html, rule.where ?? "body");
  const before = new Set((rule.not ?? []).map((s) => snip(s).toLowerCase()));
  for (const m of text.matchAll(new RegExp(rule.match, "gi"))) {
    if (before.has(snip(m[0]).toLowerCase())) continue;
    return say(page.url, text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 60));
  }
  return { found: null };
}

export async function runCheck(spec: CheckSpec | null | undefined, domain: string, read: Reader): Promise<Outcome> {
  const rules = (spec?.rules ?? []).slice(0, SPEC_MAX_RULES);
  if (!rules.some((r) => r.kind !== "person")) return { result: "manual" };
  const own = ownSite(domain, read);
  const seen: { rule: Rule; f: Found }[] = [];
  for (const rule of rules) seen.push({ rule, f: await one(rule, domain, own) });
  if (seen.some((s) => s.f === "unreadable")) return { result: "unreadable" };
  const got = seen.filter((s) => s.f !== "unreadable" && s.f.found) as { rule: Rule; f: { found: Evidence } }[];
  const evidence = got.map((s) => s.f.found);
  const missing = seen.filter((s) => !got.some((g) => g.rule === s.rule)).map((s) => s.rule.what);
  const sure = got.filter((s) => !s.rule.unsure).length;
  const auto = rules.filter((r) => r.kind !== "person").length;
  if (got.length === rules.length && sure === rules.length) return { result: "done", evidence, missing };
  if (got.length === auto) return { result: "looks_done", evidence, missing };
  return { result: sure ? "partial" : "none", evidence, missing };
}

export type CheckPatch = { check_state: CheckState; status?: ActionStatus };

/** What one outcome changes on the row, or null when it changes nothing. */
export function applyCheck(row: { status: ActionStatus; status_set_by?: string | null; held?: boolean | null }, o: Outcome, now: string): CheckPatch | null {
  if (o.result === "unreadable" || o.result === "manual") return null;
  const patch: CheckPatch = { check_state: { result: o.result, checked_at: now, evidence: o.evidence, missing: o.missing } };
  if (row.status_set_by || row.held || row.status === "done") return patch;
  if (o.result === "done" && o.evidence.length) patch.status = "done";
  else if (o.result === "partial" && row.status === "planned") patch.status = "in_progress";
  return patch;
}
