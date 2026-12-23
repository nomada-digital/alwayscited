"use client";

import { type ReactNode, useState } from "react";

/** The months that have suggestions, oldest to newest, one shown at a time. The panels arrive already drawn and shaped. */
export default function MonthPicker({ open, months }: { open: string | null; months: { month: string; label: string; tag: string | null; panel: ReactNode }[] }) {
  const [chosen, setChosen] = useState(open);
  if (!months.length) return null;
  const shown = months.some((m) => m.month === chosen) ? chosen : open;
  return (
    <>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "12px 0 4px" }} role="group" aria-label="Month">
        {months.map((m) => (
          <button key={m.month} type="button" className={m.month === shown ? "btn sm primary" : "btn sm ghost"} aria-pressed={m.month === shown} onClick={() => setChosen(m.month)}>
            {m.tag ? `${m.tag}: ${m.label}` : m.label}
          </button>
        ))}
      </div>
      {months.map((m) => <div key={m.month} hidden={m.month !== shown} data-month={m.month}>{m.panel}</div>)}
    </>
  );
}
