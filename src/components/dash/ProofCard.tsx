import Link from "next/link";

import { PlanBadge } from "./ProofSection";
import { type OnSiteBy } from "@/config/onsite";
import { type ProofView, type Audience, summary, LEVEL_LABEL } from "@/lib/proof/rules";

const PILL = { strong: "pill good", some_gaps: "pill warn", big_gaps: "pill bad" } as const;

/** The Overview's compact card for the proof section: the score line, a strength first, and the way in. */
export default function ProofCard({ view, a, by, href }: { view: ProofView; a: Audience; by: OnSiteBy; href: string }) {
  if (!view.audit) return null;
  const s = summary(view, a);
  return (
    <div className="dash-card" data-proof-card style={{ marginTop: 16 }}>
      <div className="dash-card-head">
        <div>
          <h2>How well do you articulate your experience?</h2>
          <p style={{ margin: "6px 0 0" }}><PlanBadge by={by} /></p>
        </div>
        <Link className="btn" href={href}>See the detail</Link>
      </div>
      <p style={{ margin: "10px 0 0", fontSize: 15 }}>
        {s.total ? <><b>{s.pass} of {s.total}</b> pieces of proof pass all four checks </> : <>No proof found on your site yet </>}
        <span className={PILL[s.level]}>{LEVEL_LABEL[s.level]}</span>
      </p>
      {s.strength ? <p className="muted" style={{ margin: "6px 0 0", fontSize: 13.5 }}>Working: {s.strength}</p> : null}
      {s.zero ? <p className="muted" style={{ margin: "4px 0 0", fontSize: 13.5 }}>{s.zero} {s.zero === 1 ? "service or sector has" : "services and sectors have"} no proof on the site.</p> : null}
    </div>
  );
}
