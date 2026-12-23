import type { Visits } from "@/lib/dash/traffic";

const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Visits a day: this period, and the same dates last year as a dashed grey line when there is enough of it. A day with
 * no reading breaks the line rather than dropping it to zero. Each day's column carries its figures on hover.
 */
export default function TrafficChart({ series }: { series: Visits["series"] }) {
  const W = 640, H = 160, L = 4, R = 4, T = 8, B = 4;
  const compare = series.some((p) => p.then !== null);
  const max = Math.max(1, ...series.flatMap((p) => [p.now ?? 0, p.then ?? 0]));
  const step = (W - L - R) / Math.max(1, series.length - 1);
  const x = (i: number) => (series.length === 1 ? W / 2 : L + i * step);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const path = (k: "now" | "then") => series.map((p, i) => (p[k] === null ? "" : `${i && series[i - 1]![k] !== null ? "L" : "M"}${x(i).toFixed(1)} ${y(p[k]!).toFixed(1)}`)).join(" ");
  // A day with no neighbour has no line to sit on, so it gets a dot.
  const lone = (k: "now" | "then", i: number) => series[i]![k] !== null && (series[i - 1]?.[k] ?? null) === null && (series[i + 1]?.[k] ?? null) === null;
  return (
    <figure style={{ margin: "12px 0 0" }}>
      {compare ? (
        <div className="muted" style={{ display: "flex", gap: 16, fontSize: 12.5, marginBottom: 6 }}>
          <span><i aria-hidden="true" style={{ display: "inline-block", width: 16, borderTop: "2px solid var(--accent)", verticalAlign: "middle", marginRight: 6 }} />This year</span>
          <span><i aria-hidden="true" style={{ display: "inline-block", width: 16, borderTop: "2px dashed var(--soft)", verticalAlign: "middle", marginRight: 6 }} />Same dates last year</span>
        </div>
      ) : null}
      <div className="faint num" style={{ fontSize: 11.5 }}>{max.toLocaleString("en-GB")} a day at most</div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label="Visits from search and AI, day by day" style={{ display: "block" }}>
        {[T, y(max / 2), H - B].map((v) => <line key={v} x1={0} x2={W} y1={v} y2={v} stroke="var(--hair)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        {compare ? <path d={path("then")} fill="none" stroke="var(--soft)" strokeWidth={1.5} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" /> : null}
        <path d={path("now")} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {series.map((p, i) => (lone("now", i) ? <path key={p.day} d={`M${x(i)} ${y(p.now!)}h0.01`} stroke="var(--accent)" strokeWidth={7} strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null))}
        {series.map((p, i) => (
          <rect key={p.day} x={x(i) - step / 2} y={0} width={Math.max(step, 4)} height={H} fill="transparent">
            <title>{`${short(p.day)}: ${p.now === null ? "no reading" : `${p.now.toLocaleString("en-GB")} visits`}${p.then === null ? "" : `, last year ${p.then.toLocaleString("en-GB")}`}`}</title>
          </rect>
        ))}
      </svg>
      <figcaption className="faint" style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
        <span>{short(series[0]!.day)}</span>
        {series.length > 1 ? <span>{short(series.at(-1)!.day)}</span> : null}
      </figcaption>
    </figure>
  );
}
