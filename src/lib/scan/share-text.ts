/**
 * What a shared report says, one place for the share bar, the page's og tags and the card (Danny, 15 Dec 2026).
 *
 * The public link for a result is its own scan link, /scan/<token>: it exists the moment the scan does, never expires,
 * and is already noindex (the page's robots). It shows the domain, keyword, market, headline figure and answers, and
 * never an email or lead data - the report email address is not on any page that reads this scan.
 * No imports, so the test runner loads it.
 */

/** The sums over the engines' own counts: answers that came back, and those that named the brand. */
export function engineTotals(engines: readonly { answered: number; named: number }[]): { named: number; total: number } {
  return {
    named: engines.reduce((n, e) => n + e.named, 0),
    total: engines.reduce((n, e) => n + e.answered, 0),
  };
}

/** "Named in 3 of 12 AI answers"; null when no answer came back, because a figure out of nothing is not a figure. */
export function namedHeadline(named: number, total: number): string | null {
  if (!Number.isFinite(named) || !Number.isFinite(total) || total <= 0 || named < 0 || named > total) return null;
  return `Named in ${named} of ${total} AI answers`;
}

/** The line that goes with the link on LinkedIn, X and the phone's share sheet. */
export function shareLine(domain: string, named: number, total: number): string {
  const figure = namedHeadline(named, total);
  return figure ? `${domain}: ${figure.charAt(0).toLowerCase()}${figure.slice(1)}. See the report:` : `The AI visibility report for ${domain}:`;
}

export function linkedInShareUrl(url: string): string {
  return "https://www.linkedin.com/sharing/share-offsite/?url=" + encodeURIComponent(url);
}

export function xShareUrl(url: string, text: string): string {
  return "https://twitter.com/intent/tweet?text=" + encodeURIComponent(text) + "&url=" + encodeURIComponent(url);
}
