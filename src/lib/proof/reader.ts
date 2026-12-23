/**
 * The audit's page reader (supabase/scripts/proof-audit.mts), in one place since 23 Dec 2026 so the suggestion checker
 * reads a customer's site exactly as the audit does: plain public fetches, our own user agent, a size cap, a timeout,
 * nothing run in a browser. Pure apart from fetch, so `node --test` and the scripts load it.
 */
export const UA = "alwayscited-proof-audit/1.0 (+https://alwayscited.com)";
export const PAGE_TIMEOUT_MS = 12000;
export const PAGE_MAX_CHARS = 1_500_000;
export const SITEMAP_MAX_FILES = 12;
export const SITEMAP_MAX_URLS = 800;

export const strip = (h: string) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<svg[\s\S]*?<\/svg>|<!--[\s\S]*?-->/gi, " ");
export const noChrome = (h: string) => strip(h).replace(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, " ");
export const textOf = (h: string) => h.replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/blockquote)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&pound;/g, "£").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
export const norm = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
export const key = (u: string) => { try { const x = new URL(u); x.hash = ""; x.search = ""; return (x.origin + x.pathname).replace(/\/+$/, "").replace("://www.", "://").toLowerCase(); } catch { return u; } };
export const linksOf = (h: string, base: string) => [...h.matchAll(/<a\b[^>]*?href=["']([^"'#]+[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)].flatMap((m) => { try { return [{ href: new URL(m[1]!, base).toString(), text: textOf(m[2]!).slice(0, 80) }]; } catch { return []; } });

export type Fetched = { url: string; html: string };

export async function get(url: string): Promise<Fetched | null> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xml" }, redirect: "follow", signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
    if (!r.ok) return null;
    const html = (await r.text()).slice(0, PAGE_MAX_CHARS);
    return { url: r.url, html };
  } catch { return null; }
}

export async function sitemapUrls(origin: string, read: typeof get = get): Promise<string[]> {
  const seen = new Set<string>(); const out: string[] = [];
  const queue = [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`];
  for (let i = 0; i < queue.length && i < SITEMAP_MAX_FILES; i++) {
    const r = await read(queue[i]!); if (!r) continue;
    for (const m of r.html.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
      const u = m[1]!.replace(/&amp;/g, "&");
      if (/\.xml(\.gz)?$/i.test(u)) { if (!seen.has(u)) { seen.add(u); queue.push(u); } } else out.push(u);
    }
  }
  return [...new Set(out)].slice(0, SITEMAP_MAX_URLS);
}
