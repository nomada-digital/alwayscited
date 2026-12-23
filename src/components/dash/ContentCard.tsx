import Link from "next/link";

import { CONTENT_SECTION_NAME, REDESIGN_HEADING, REDESIGN_LINE, type OnSite, monthGroups, statusView } from "@/lib/proof/content";
import type { ActionRow } from "@/lib/proof/rules";

/** The Overview's compact card: the month that is open on Your plan, its titles and statuses, and the way in. */
export default function ContentCard({ actions, site, today, href }: { actions: ActionRow[]; site: OnSite; today: string; href: string }) {
  const { months, open } = monthGroups(actions.filter((a) => !a.held), today);
  const m = months.find((x) => x.month === open);
  if (!m) return null;
  return (
    <div className="dash-card" data-content-card style={{ marginTop: 16 }}>
      <div className="dash-card-head">
        <div>
          <h2>{site.redesign ? REDESIGN_HEADING : CONTENT_SECTION_NAME}</h2>
          <p className="intro">{m.tag ? `${m.tag}: ${m.label}` : m.label}{site.redesign ? `. ${REDESIGN_LINE}` : ""}</p>
        </div>
        <Link className="btn" href={href}>See it on your plan</Link>
      </div>
      <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0 }}>
        {m.items.map((x) => {
          const s = statusView(x.status, site.redesign);
          return (
            <li key={x.id} style={{ borderTop: "1px solid var(--wash-line)", padding: "8px 0", display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
              <span className={s.pill}>{s.label}</span>
              <span style={{ fontWeight: 600, flex: "1 1 240px" }}>{x.title}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
