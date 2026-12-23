"use client";

import { useState } from "react";

/** The copy-to-Claude brief button (as the schema page's "Ask an AI to add it" tab): the brief is shown to read, and copied in one press. */
export default function CopyBrief({ brief, copyLabel = "Copy the brief for Claude", readLabel = "Read the brief" }: { brief: string; copyLabel?: string; readLabel?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(brief);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div style={{ marginTop: 8 }}>
      <button className="btn sm primary" onClick={copy}>{copied ? "Copied" : copyLabel}</button>
      <details style={{ marginTop: 8 }}>
        <summary style={{ cursor: "pointer", fontSize: 13 }}>{readLabel}</summary>
        <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12, maxHeight: 320, overflow: "auto", background: "var(--chip)", borderRadius: 10, padding: 12, margin: "8px 0 0" }}>{brief}</pre>
      </details>
    </div>
  );
}
