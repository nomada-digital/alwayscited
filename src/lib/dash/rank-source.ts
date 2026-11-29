/**
 * Which figure is a keyword's Google position (29 Nov 2026, Danny): the simulated check (DataForSEO) could not reproduce what people
 * in York see, so the primary rank is Search Console's average position, which is real searches. Pure.
 *
 *   - Search Console has impressions for the keyword: that average is the position, labelled "Search Console (real searches)".
 *   - It has none: the simulated check stands in, labelled "Simulated check", or nothing when it has not read either.
 *   - Both, and they are more than 5 places apart: Search Console is shown and "simulated check differs" is flagged.
 *
 * The simulated check's AI Overview and "listed via" findings are never a position: they are shown as "seen in a recent check".
 */
export const RANK_DIFF_PLACES = 5;
/** A simulated read that found no result in the top 100, set against Search Console, counts as this far down. */
const NOT_FOUND_AS = 101;

export type RankFigure = {
  pos: number | null;
  source: "gsc" | "sim" | null;
  /** Both exist and are more than RANK_DIFF_PLACES apart. */
  differs: boolean;
  /** The simulated check's position when it was read (null: not read, or not in the top 100). */
  sim: number | null;
  simRead: boolean;
  gscImpr: number;
  from?: string;
  to?: string;
};

export function chooseRank(p: {
  gsc: { pos: number | null; impr: number; from?: string; to?: string } | null | undefined;
  simPos: number | null;
  simRead: boolean;
}): RankFigure {
  const usable = !!p.gsc && p.gsc.pos != null && p.gsc.impr > 0;
  if (usable) {
    const gscPos = Math.round(p.gsc!.pos! * 10) / 10;
    const simAs = p.simPos ?? (p.simRead ? NOT_FOUND_AS : null);
    return {
      pos: gscPos,
      source: "gsc",
      differs: simAs !== null && Math.abs(gscPos - simAs) > RANK_DIFF_PLACES,
      sim: p.simPos,
      simRead: p.simRead,
      gscImpr: p.gsc!.impr,
      ...(p.gsc!.from && p.gsc!.to ? { from: p.gsc!.from, to: p.gsc!.to } : {}),
    };
  }
  return { pos: p.simPos, source: p.simRead ? "sim" : null, differs: false, sim: p.simPos, simRead: p.simRead, gscImpr: 0 };
}
