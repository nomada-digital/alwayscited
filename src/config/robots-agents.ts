/**
 * The crawlers robots.txt names, one list for both hosts: src/app/robots.ts
 * allows them the marketing site, and src/proxy.ts refuses them the whole of
 * the dashboard's own host (8 Oct 2026). A plain module so the proxy does not
 * import a metadata route file.
 */
export const ROBOTS_AGENTS: readonly string[] = [
  "*",
  "Googlebot",
  "Bingbot",
  "GPTBot",
  "ClaudeBot",
  "Google-Extended",
  "PerplexityBot",
  "anthropic-ai",
];

/**
 * The link-preview fetchers (Danny, 15 Dec 2026): LinkedIn's composer said "Cannot display preview" for a shared report
 * because every agent above, `*` included, was told to stay out of /scan/ and /api/ - and LinkedInBot, Twitterbot and
 * Facebook's scraper obey robots.txt. A group that names a crawler replaces `*` for it, so these get their own: they may
 * read a report's page (for its og tags) and the card image under /api/scan/, and stay out of everything else closed
 * above. Fetching is not indexing: the page keeps its noindex tag and x-robots-tag header, which these fetchers honour
 * by not indexing. Nothing here widens what a search engine may fetch.
 */
export const PREVIEW_AGENTS: readonly string[] = [
  "LinkedInBot",
  "Twitterbot",
  "facebookexternalhit",
  "Facebot",
  "Slackbot",
  "Slack-ImgProxy",
  "WhatsApp",
  "TelegramBot",
  "Discordbot",
  "SkypeUriPreview",
];
export const PREVIEW_ALLOWED = ["/scan/", "/api/scan/"];


/** One robots.txt group per preview fetcher: everything in `closed` stays closed to it except what a preview needs. */
export function previewRules(closed: readonly string[]): Array<{ userAgent: string; allow: string[]; disallow: string[] }> {
  return PREVIEW_AGENTS.map((userAgent) => ({
    userAgent,
    allow: ["/", ...PREVIEW_ALLOWED],
    disallow: closed.filter((c) => !PREVIEW_ALLOWED.includes(c) && c !== "/api/"),
  }));
}
