import { ImageResponse } from "next/og";

import { D, WASH } from "@/components/home/dark";
import { T } from "@/config/tokens";
import { readShareFigure } from "@/lib/scan/share";
import { namedHeadline } from "@/lib/scan/share-text";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The social preview for a shared report (Danny, 15 Dec 2026): the domain, the headline figure and the keyword and
 * market, on the site's own dark card. A route rather than an opengraph-image file because og-card.test.mts holds the
 * site to one card of that name. Read-only and spends nothing; it says only what the public report page says.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const fig = await readShareFigure(token);
  const headline = fig ? namedHeadline(fig.named, fig.total) : null;
  const where = fig ? [fig.keyword, fig.market].filter(Boolean).join(" · ") : "";
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          boxSizing: "border-box",
          padding: "52px 64px 56px",
          backgroundColor: D.ground,
          backgroundImage: WASH,
          color: T.surface,
        }}
      >
        <div style={{ display: "flex", fontSize: "30px", fontWeight: 700, letterSpacing: "-0.9px" }}>
          <span>always</span>
          <span style={{ color: T.accent }}>cited</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
          <div style={{ display: "flex", fontSize: "34px", fontWeight: 600, opacity: 0.8 }}>{fig ? fig.domain : "AI visibility report"}</div>
          <div style={{ display: "flex", fontSize: "84px", fontWeight: 700, letterSpacing: "-3px", lineHeight: 1.05, marginTop: "14px" }}>
            {headline ?? "Is your business named when people ask AI?"}
          </div>
          {where ? <div style={{ display: "flex", fontSize: "30px", marginTop: "22px", opacity: 0.8 }}>{where}</div> : null}
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=300, s-maxage=3600" } },
  );
}
