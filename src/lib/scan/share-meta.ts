import type { Metadata } from "next";

export const SITE_ORIGIN = "https://alwayscited.com";

/**
 * The og and twitter tags of a shared report (Danny, 15 Dec 2026). The card and page URLs are written absolute on
 * purpose: LinkedIn and Facebook want an absolute https og:image and og:url, and a relative one leans on metadataBase.
 * A plain module (no server-only) so a test can render it.
 */
export function shareMetadata(token: string, title: string): Metadata {
  const t = encodeURIComponent(token);
  const card = `${SITE_ORIGIN}/api/scan/${t}/card`;
  const description = "Which AI answers name this business, and which do not. A free check from alwayscited.";
  return {
    description,
    openGraph: { title, description, type: "website", url: `${SITE_ORIGIN}/scan/${t}`, siteName: "alwayscited", images: [{ url: card, width: 1200, height: 630, alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [card] },
  };
}
