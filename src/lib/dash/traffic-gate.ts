/**
 * Who has a Traffic page (23 Dec 2026): a customer whose hub record holds at least one day of visits, so one appears by
 * itself once data arrives and no list of customers is kept here. The nav is on every page, so the answer is kept per
 * customer: an hour when the hub answered, a minute when it did not (so a slow hub is not waited on by every page, and
 * a failure does not hide the page for long). A read that fails or runs past the timeout hides the page. Plain module:
 * node --test runs it.
 */
export const GATE_KEEP_MS = 60 * 60_000;
export const GATE_RETRY_MS = 60_000;
export const GATE_TIMEOUT_MS = 2500;

/** true or false when the hub answered; null, or a throw, when it could not be read. */
export type VisitsRead = () => Promise<boolean | null>;

export function trafficGate({ now = Date.now, timeoutMs = GATE_TIMEOUT_MS }: { now?: () => number; timeoutMs?: number } = {}) {
  const kept = new Map<string, { until: number; answer: Promise<boolean> }>();
  return (key: string, read: VisitsRead): Promise<boolean> => {
    const held = kept.get(key);
    if (held && held.until > now()) return held.answer;
    // One read in flight per customer: the layout and the page share it.
    const entry = { until: Infinity, answer: Promise.resolve(false) };
    kept.set(key, entry);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((done) => { timer = setTimeout(() => done(null), timeoutMs); });
    entry.answer = Promise.race([Promise.resolve().then(read), late])
      .catch(() => null)
      .then((got) => {
        clearTimeout(timer);
        entry.until = now() + (got === null ? GATE_RETRY_MS : GATE_KEEP_MS);
        return got === true;
      });
    return entry.answer;
  };
}
