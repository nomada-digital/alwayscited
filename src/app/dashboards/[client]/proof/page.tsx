import type { Metadata } from "next";
import Link from "next/link";

import ProofSection, { PlanBadge } from "@/components/dash/ProofSection";
import { PageHead } from "@/components/dash/Shell";
import { isSampleClient } from "@/lib/dash/host";
import { onSiteBy, onSiteCopy } from "@/config/onsite";
import { pageData } from "@/lib/dash/page-data";
import { readAudience, readProof } from "@/lib/proof/proof-data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your experience", robots: { index: false, follow: false } };

/**
 * "How well do you articulate your experience?" (Danny, 20 Dec 2026): the case study and testimonial gap view, part of
 * the on-site work in the alwayscited plan. Same page for the customer and the hub's view-as; the view-as adds only the
 * edit controls and the internal notes (`staff`), which are removed from the data for everyone else (proof-data.ts).
 */
export default async function Proof({ params }: { params: Promise<{ client: string }> }) {
  const { client: slug } = await params;
  const { ws, raw, base, viewAs } = await pageData(slug);
  const staff = !!viewAs;
  const view = isSampleClient(raw.client.id) ? { audit: null, items: [], gaps: [], actions: [], sectors: [] } : await readProof(raw.client.id, staff);
  const a = isSampleClient(raw.client.id) ? "b2b" : await readAudience(raw.client.id);
  return (
    <>
      <PageHead
        micro={<>Your experience · {onSiteCopy(onSiteBy(slug)).badge}</>}
        title="How well do you articulate your experience?"
        intro="People now ask AI tools about their specific problem, and the pages AI picks are named, problem-first proof. A business that has done the work but does not say so clearly gets skipped."
      >
        <PlanBadge by={onSiteBy(slug)} />
        <p style={{ margin: "10px 0 0", fontSize: 13.5 }}><Link href={`${base}/${slug}/${ws.client.tier === "tracked" ? "plan" : "managed"}#on-site`}>Back to your plan</Link></p>
      </PageHead>
      <ProofSection view={view} a={a} by={onSiteBy(slug)} tier={ws.client.tier} tierCited={ws.client.tier !== "tracked"} base={base} slug={slug} staff={staff} today={ws.today} defaultMonth={`${ws.today.slice(0, 7)}-01`} />
    </>
  );
}
