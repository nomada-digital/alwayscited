import type { Metadata } from "next";
import Link from "next/link";

import { longDay } from "@/components/dash/Figures";
import { PageHead } from "@/components/dash/Shell";
import SourceLogo from "@/components/dash/SourceLogo";
import TrafficChart from "@/components/dash/TrafficChart";
import { isSampleClient } from "@/lib/dash/host";
import { pageData } from "@/lib/dash/page-data";
import { PERIODS, type Console, type Visits, change, consoleTotals, periodFrom, periodRange, visitsFor } from "@/lib/dash/traffic";
import { loadTraffic } from "@/lib/dash/traffic-io";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Traffic", robots: { index: false, follow: false } };

const n = (v: number) => Math.round(v).toLocaleString("en-GB");
const PERIOD_LABEL = { week: "Week", month: "Month", quarter: "Quarter" } as const;

function Delta({ now, then }: { now: number; then: number | null | undefined }) {
  const p = change(now, then);
  if (p === null) return then === 0 && now > 0 ? <span className="muted">none last year</span> : null;
  return <span className={p > 0 ? "up" : p < 0 ? "down" : ""}>{p > 0 ? "+" : ""}{p}%</span>;
}

function Pages({ title, rows }: { title: string; rows: Visits["pages"]["search"] }) {
  return (
    <div style={{ minWidth: 0 }}>
      <table className="tbl" style={{ tableLayout: "fixed", width: "100%" }}>
        <thead><tr><th>{title}</th><th className="r" style={{ width: 64 }}>Visits</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.page}><td style={{ overflowWrap: "anywhere" }}>{r.page === "/" ? "Home page" : r.page}</td><td className="r num">{n(r.sessions)}</td></tr>)}
          {rows.length ? null : <tr><td colSpan={2} className="muted">None recorded in this period.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function Figure({ label, f }: { label: string; f: NonNullable<Console> }) {
  return (
    <div>
      <div className="muted" style={{ fontSize: 12.5 }}>{label}</div>
      <div><b className="num" style={{ fontSize: 22 }}>{n(f.clicks)}</b> <span className="muted" style={{ fontSize: 12.5 }}>clicks</span></div>
      <div className="muted num" style={{ fontSize: 12.5 }}>{n(f.impressions)} impressions</div>
    </div>
  );
}

export default async function Traffic({ params, searchParams }: { params: Promise<{ client: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client: slug } = await params;
  const sp = await searchParams;
  const period = periodFrom(sp.period);
  const { raw, ws, base, demo, viewAs } = await pageData(slug);
  const head = <PageHead micro="Traffic · Google Analytics" title="Visits from search and AI" intro="People who arrived on your site from a search engine or an AI assistant, compared with the same dates last year." />;
  // A shared demo link and the sample client never read real visit figures.
  if ((demo && !viewAs) || isSampleClient(raw.client.id)) return <>{head}<div className="dash-card"><p className="muted" style={{ margin: 0 }}>Traffic is not shown on a demo dashboard.</p></div></>;

  const data = await loadTraffic(raw.client, period, ws.today);
  const { anchor, start } = periodRange(period, ws.today);
  const connected = !!data.hub?.days.length;
  const v = data.hub && connected ? visitsFor(data.hub, period, ws.today) : null;
  const gsc = ws.connections.gsc;
  const gscOn = gsc?.via === "google" && gsc.status === "connected";
  const search = gscOn ? consoleTotals(data.gsc, start, anchor) : null;
  const ai = gscOn ? consoleTotals(data.ai, start, anchor) : null;
  const integrations = `${base}/${slug}/integrations`;
  const canConnect = ws.canWrite || !!viewAs;

  return (
    <>
      {head}
      {connected ? (
        <div className="seg" role="group" aria-label="Period" style={{ marginBottom: 12 }}>
          {PERIODS.map((p) => <Link key={p} className="seg-link" aria-pressed={p === period} href={`${base}/${slug}/traffic${p === "month" ? "" : `?period=${p}`}`} scroll={false}>{PERIOD_LABEL[p]}</Link>)}
        </div>
      ) : null}

      {!data.hub ? (
        <div className="dash-card"><p className="muted" style={{ margin: 0 }}>Your visit figures couldn&apos;t be loaded just now. Please try again shortly.</p></div>
      ) : !connected ? (
        <div className="dash-card" style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <p style={{ margin: 0, flex: "1 1 260px" }}>{ws.connections.ga4?.status === "connected" ? "Google Analytics is connected, but no visit figures have reached this page yet." : "Google Analytics isn't connected, so there are no visit figures to show."}</p>
          {canConnect && ws.connections.ga4?.status !== "connected" ? <Link className="btn primary" href={`${integrations}#connect-ga4`}>Connect</Link> : null}
        </div>
      ) : !v ? (
        <div className="dash-card"><p className="muted" style={{ margin: 0 }}>No visits have been recorded for this period yet.</p></div>
      ) : (
        <>
          <div className="dash-card">
            <h2>{n(v.total)} visits</h2>
            <p className="intro">
              {longDay(v.start)} to {longDay(v.end)}: {n(v.search)} from search, {n(v.ai)} from AI.
              {v.days < v.span ? ` Readings for ${v.days} of ${v.span} days.` : ""}
            </p>
            <p style={{ margin: "6px 0 0", fontSize: 13.5 }}>
              {v.last
                ? <><Delta now={v.total} then={v.last.total} /> <span className="muted">on the same dates last year ({n(v.last.total)} visits)</span></>
                : <span className="muted">No earlier data to compare these dates with.</span>}
            </p>
            <TrafficChart series={v.series} />
          </div>

          <div className="dash-card">
            <h2>By source</h2>
            <table className="tbl" style={{ marginTop: 6 }}>
              <thead><tr><th>Source</th><th className="r">Visits</th>{v.last ? <><th className="r">Last year</th><th className="r">Change</th></> : null}</tr></thead>
              <tbody>
                {v.sources.map((s) => (
                  <tr key={s.key}>
                    <td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><SourceLogo source={s.key} />{s.label}</span></td>
                    <td className="r num">{n(s.now)}</td>
                    {v.last ? <><td className="r num">{n(s.then ?? 0)}</td><td className="r num"><Delta now={s.now} then={s.then} /></td></> : null}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="faint" style={{ fontSize: 12, margin: "10px 0 0" }}>Clicks from Google&apos;s AI Overviews and AI Mode are counted inside Google. Source: Google Analytics, visits to {longDay(v.end)}.</p>
          </div>

          <div className="dash-card">
            <h2>Top landing pages</h2>
            <p className="intro">The first page people saw.{v.pagesSince ? ` Pages have only been recorded since ${longDay(v.pagesSince)}, so these cover part of the period.` : ""}</p>
            <div className="dash-grid k2" style={{ marginTop: 8 }}>
              <Pages title="From search" rows={v.pages.search} />
              <Pages title="From AI" rows={v.pages.ai} />
            </div>
          </div>
        </>
      )}

      <div className="dash-card" style={{ marginTop: 16 }}>
        <h2>On Google</h2>
        {!gscOn ? (
          <p className="intro">
            Search Console isn&apos;t connected, so clicks and impressions aren&apos;t shown.
            {canConnect ? <> <Link href={`${integrations}#connect-gsc`}>Connect it</Link>.</> : null}
          </p>
        ) : search || ai ? (
          <>
            <p className="intro">{longDay(start)} to {longDay((search ?? ai)!.to)}. These count clicks on Google, a different measure from the visits above, so they are not added to them.</p>
            <div style={{ display: "flex", gap: 32, flexWrap: "wrap", marginTop: 10 }}>
              {search ? <Figure label="All of Google search" f={search} /> : null}
              {ai ? <Figure label="Of which, AI Overviews and AI Mode" f={ai} /> : null}
            </div>
            <p className="faint" style={{ fontSize: 12, margin: "10px 0 0" }}>Source: Google Search Console.</p>
          </>
        ) : <p className="intro">No Search Console figures for these dates yet. Google publishes them a few days late.</p>}
      </div>
    </>
  );
}
