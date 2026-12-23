import EngineLogo from "@/components/EngineLogo";
import type { SourceKey } from "@/lib/dash/traffic";

/** The mark beside each traffic source. Where a source is several things ("Other search"), a plain line icon. */
export default function SourceLogo({ source, size = 16 }: { source: SourceKey; size?: number }) {
  if (source === "google") return <EngineLogo engine="google_aio" size={size} />;
  if (source === "chatgpt" || source === "perplexity" || source === "gemini" || source === "claude") return <EngineLogo engine={source} size={size} />;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>
      {source === "bing" ? <path d="M4 1.5l3 1.1v8.1l3-1.7-1.6-.8-.9-2.3 5 1.8v2.8L7 14.5l-3-1.7z" fill="currentColor" stroke="none" /> : null}
      {source === "other_search" ? <path d="M7 12a5 5 0 100-10 5 5 0 000 10zM10.7 10.7L14 14" /> : null}
      {source === "other_ai" ? <path d="M8 1.8l1.6 3.9 3.9 1.6-3.9 1.6L8 12.8 6.4 8.9 2.5 7.3l3.9-1.6z" /> : null}
    </svg>
  );
}
