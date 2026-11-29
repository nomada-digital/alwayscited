/**
 * Which figure is a keyword's Google position (29 Nov 2026, Danny, replacing the Search-Console-first trial of the same day): the
 * daily check is the position for every client, because it reads Google from one fixed place and device every time, where Search
 * Console's average "can be all over the place". Search Console is a second line beneath it, and only when it is worth reading. Pure.
 *
 *   - The position is always the daily check's reading (or what it says when it found nothing or could not read).
 *   - Search Console's average is shown under it, labelled "Search Console, real searches" with its dates, only when the keyword has
 *     CONSOLE_LINE_MIN_IMPRESSIONS or more impressions over those 28 days. Fewer, and it is not shown at all.
 *   - Both, and they are more than RANK_DIFF_PLACES apart: the line is flagged.
 *
 * This replaces the older stand-in (console-fallback.ts, 16 Nov 2026), where Search Console took the position's place when the daily
 * read failed or found nothing: it never takes the position's place now.
 */
export const RANK_DIFF_PLACES = 5;
export const CONSOLE_LINE_MIN_IMPRESSIONS = 50;
/** A daily read that found no result in the top 100, set against Search Console, counts as this far down. */
const NOT_FOUND_AS = 101;

export type ConsoleLine = {
  /** Search Console's average position, to one decimal place. */
  pos: number;
  impr: number;
  from?: string;
  to?: string;
  /** The daily check read Google today and is more than RANK_DIFF_PLACES from this average. */
  differs: boolean;
};

export function consoleLine(p: {
  gsc: { pos: number | null; impr: number; from?: string; to?: string } | null | undefined;
  /** The daily check's position (null: not in the top 100, or not read). */
  pos: number | null;
  /** Whether the daily check has a current reading to compare with (false: never read, or today's read failed). */
  read: boolean;
}): ConsoleLine | null {
  const g = p.gsc;
  if (!g || g.pos == null || g.impr < CONSOLE_LINE_MIN_IMPRESSIONS) return null;
  const pos = Math.round(g.pos * 10) / 10;
  const daily = !p.read ? null : (p.pos ?? NOT_FOUND_AS);
  return {
    pos,
    impr: g.impr,
    ...(g.from && g.to ? { from: g.from, to: g.to } : {}),
    differs: daily !== null && Math.abs(pos - daily) > RANK_DIFF_PLACES,
  };
}
