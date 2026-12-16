"use client";

import { useState } from "react";

import { SCAN_LIMITS } from "@/config/contact";
import { T } from "@/config/tokens";
import { track } from "@/lib/analytics";
import { OFFER_COPY } from "@/lib/scan/email-offer";
import { checkLeadEmail } from "@/lib/scan/lead-email";
import { linkedInShareUrl, shareLine, xShareUrl } from "@/lib/scan/share-text";

const BTN: React.CSSProperties = { color: T.ink, background: T.surface, border: "1px solid " + T.line };

/**
 * "Email me this report" and "Share", under the keyword and market chip on every finished report (Danny, 15 Dec 2026,
 * after Vital Agency asked whether the report is sent). Nothing goes out unless the visitor asks.
 *
 * Email: the existing /email-report door - the same message the offer during a run sends: the headline figure and a link
 * to this report, once per scan, with a cooldown per caller. On a partner's scan (`partner`) it is still marked as the
 * partner's at confirm and the message carries no follow-up line; the privacy line here says so.
 *
 * Share: the report's own link is the public link (/scan/<token>, noindex, no email or lead data on it); its og tags carry
 * the headline figure and a card. Copy link, LinkedIn, X, and the phone's share sheet where the browser has one.
 */
export default function ResultActions(p: { token: string; domain: string; named: number; total: number; partner: boolean; mailedTo?: string | null }) {
  const [mailOpen, setMailOpen] = useState(false);
  // Set once the stored address could not be used, so the form is offered instead.
  const [useForm, setUseForm] = useState(!p.mailedTo);
  const [shareOpen, setShareOpen] = useState(false);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  const url = () => window.location.origin + "/scan/" + p.token;
  const line = shareLine(p.domain, p.named, p.total);
  const canNative = typeof navigator !== "undefined" && typeof navigator.share === "function";

  /**
   * One post, to the door the "Rather not wait?" box uses, with `resend` so a report that was already mailed at completion
   * goes again (report-resend.ts says why it did not before). No address in the body means the one on the scan. Nothing is
   * said as sent until the route says the provider accepted it.
   */
  async function post(email: string | null): Promise<boolean> {
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/scan/" + p.token + "/email-report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email ?? "", resend: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(data.message ?? "We could not send that just now. Please try again.");
        return false;
      }
      setNote((data.message ?? "Sent - it is in your inbox.") + (data.sent ? " If it is not there in a few minutes, check your spam folder." : ""));
      track("free_scan_email", { lead_type: "scan_email" });
      return true;
    } catch {
      setErr("We could not reach the checker. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const check = checkLeadEmail(to);
    if (!check.ok) {
      setErr(to.trim() ? check.message : "Enter your email address.");
      return;
    }
    await post(to);
  }

  /** Press: an address already on the scan is used straight away; otherwise the small form opens. */
  async function pressMail() {
    if (mailOpen) {
      setMailOpen(false);
      return;
    }
    setMailOpen(true);
    if (p.mailedTo && !note && !busy) {
      setUseForm(!(await post(null)));
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url());
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy this link", url());
    }
  }

  async function nativeShare() {
    try {
      await navigator.share({ title: line, text: line, url: url() });
    } catch {
      /* closed the sheet: nothing to do */
    }
  }

  return (
    <div data-figure="result-actions" style={{ marginTop: "12px" }}>
      <div className="res-actions-row">
        <button type="button" className="res-btn" style={BTN} aria-expanded={mailOpen} onClick={pressMail}>
          Email me this report
        </button>
        <button type="button" className="res-btn" style={BTN} aria-expanded={shareOpen} onClick={() => setShareOpen((o) => !o)}>
          Share
        </button>
      </div>
      {mailOpen ? (
        note ? (
          <p aria-live="polite" style={{ margin: "10px 0 0", fontSize: "14px", color: T.ink }}>{note}</p>
        ) : p.mailedTo && !useForm ? (
          <p aria-live="polite" style={{ margin: "10px 0 0", fontSize: "14px", color: T.ink }}>{busy ? "Sending to " + p.mailedTo + "..." : err}</p>
        ) : (
          <form onSubmit={send} noValidate style={{ marginTop: "10px", maxWidth: "460px" }}>
            <label htmlFor="result-mail-to" className="sr-only">{OFFER_COPY.label}</label>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <input
                id="result-mail-to"
                type="email"
                name="email"
                autoComplete="email"
                placeholder={OFFER_COPY.placeholder}
                maxLength={SCAN_LIMITS.email}
                value={to}
                onChange={(e) => setTo(e.target.value)}
                aria-invalid={Boolean(err)}
                style={{ flex: "1 1 200px", minWidth: 0, minHeight: "40px", padding: "0 12px", fontSize: "14px", fontFamily: "inherit", color: T.ink, background: T.surface, border: "1px solid " + T.line, borderRadius: "10px" }}
              />
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Sending..." : OFFER_COPY.submit}</button>
            </div>
            {err ? <p role="alert" style={{ margin: "6px 0 0", fontSize: "0.8125rem", color: T.badFg }}>{err}</p> : null}
            <p style={{ margin: "6px 0 0", fontSize: "12px", lineHeight: 1.5, color: T.soft }}>
              {p.partner ? "We use it to send you this report and nothing else. No one follows up." : OFFER_COPY.privacy}
            </p>
          </form>
        )
      ) : null}
      {shareOpen ? (
        <div className="res-actions-row" style={{ marginTop: "10px" }}>
          <button type="button" className="res-btn" style={BTN} onClick={copy}>{copied ? "Link copied" : "Copy link"}</button>
          <a className="res-btn" style={BTN} target="_blank" rel="noopener noreferrer" href={linkedInShareUrl(typeof window === "undefined" ? "" : url())}>LinkedIn</a>
          <a className="res-btn" style={BTN} target="_blank" rel="noopener noreferrer" href={xShareUrl(typeof window === "undefined" ? "" : url(), line)}>X</a>
          {canNative ? <button type="button" className="res-btn" style={BTN} onClick={nativeShare}>More...</button> : null}
        </div>
      ) : null}
    </div>
  );
}
