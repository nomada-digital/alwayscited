/**
 * "Email me this report" on a finished report (16 Dec 2026, Danny: "the emails are still not arriving").
 *
 * ## Why the button never sent
 *
 * It posted to the right door - the same /email-report route as the "Rather not wait?" box - and the door answered
 * without sending. By the time anybody is looking at a finished report, the scan has nearly always been mailed already:
 * the address given at the gate or in the box is on the row, and `runScan` sent the report the moment it completed, which
 * stamped `report_email_sent_at`. The route's already-sent guard then replied "That is already on its way to you" and
 * returned; the address typed into the button was never even written, because the write is filtered on
 * `report_email_sent_at is null`. The first message may be in spam or may never have been looked for, and the visitor
 * pressing the button is saying so. A second cause for anyone testing: the fifteen-minute per-caller cooldown, which
 * counts the caller's other scans, so a second scan's button inside fifteen minutes was a 429.
 *
 * The box worked because it only ever runs before the first send, when the guard is open.
 *
 * ## What a resend is
 *
 * The same route and the same send (`sendRequestedReport`: same template, provider call and sender), with `resend: true`
 * on a completed scan. The already-sent stamp is given back so the one claim can be taken again, at most once a minute
 * per scan. With no address in the body it goes to the address already on the scan, and says so masked.
 *
 * No `server-only` and relative imports: `node --test` loads it.
 */
import { maskEmail } from "./mask-email.ts";

/** The least time between two sends of one scan's report. A double click, not a stranger: the address is the scan's own. */
export const RESEND_GAP_MS = 60_000;

/** Milliseconds still to wait before this scan's report may go again; 0 when it may. */
export function resendWaitMs(lastSentAt: string | null, now: number): number {
  if (!lastSentAt) return 0;
  const sent = Date.parse(lastSentAt);
  if (!Number.isFinite(sent)) return 0;
  return Math.max(0, sent + RESEND_GAP_MS - now);
}

/** What the visitor is told after the provider accepted the message - never before. */
export function sentToMessage(email: string): string {
  return `Sent to ${maskEmail(email)}.`;
}
