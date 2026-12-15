"use client";

import { useState } from "react";

import { SCAN_LIMITS } from "@/config/contact";
import { T } from "@/config/tokens";
import { track } from "@/lib/analytics";
import { OFFER_COPY } from "@/lib/scan/email-offer";
import { checkLeadEmail } from "@/lib/scan/lead-email";
import { linkedInShareUrl, shareLine, xShareUrl } from "@/lib/scan/share-text";

const BTN: React.CSSProperties = {
  padding: "6px 14px",
  fontSize: "13px",
  fontWeight: 600,
  fontFamily: "inherit",
  color: T.ink,
  background: T.surface,
  border: "1px solid " + T.line,
  borderRadius: "8px",
  cursor: "pointer",
  textDecoration: "none",
  display: "inline-block",
};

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
export default function ResultActions(p: { token: string; domain: string; named: number; total: number; partner: boolean }) {
  const [mailOpen, setMailOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  const url = () => window.location.origin + "/scan/" + p.token;
  const line = shareLine(p.domain, p.named, p.total);
  const canNative = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const check = checkLeadEmail(to);
    if (!check.ok) {
      setErr(to.trim() ? check.message : "Enter your email address.");
      return;
    }
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/scan/" + p.token + "/email-report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: to }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(data.message ?? "We could not send that just now. Please try again.");
        return;
      }
      setNote((data.message ?? "Sent - it is in your inbox.") + (data.sent ? " If it is not there in a few minutes, check your spam folder." : ""));
      track("free_scan_email", { lead_type: "scan_email" });
    } catch {
      setErr("We could not reach the checker. Please try again.");
    } finally {
      setBusy(false);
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
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" style={BTN} aria-expanded={mailOpen} onClick={() => setMailOpen((o) => !o)}>
          Email me this report
        </button>
        <button type="button" style={BTN} aria-expanded={shareOpen} onClick={() => setShareOpen((o) => !o)}>
          Share
        </button>
      </div>
      {mailOpen ? (
        note ? (
          <p aria-live="polite" style={{ margin: "10px 0 0", fontSize: "14px", color: T.ink }}>{note}</p>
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
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Sending..." : "Send"}</button>
            </div>
            {err ? <p role="alert" style={{ margin: "6px 0 0", fontSize: "0.8125rem", color: T.badFg }}>{err}</p> : null}
            <p style={{ margin: "6px 0 0", fontSize: "12px", lineHeight: 1.5, color: T.soft }}>
              {p.partner ? "We use it to send you this report and nothing else. No one follows up." : OFFER_COPY.privacy}
            </p>
          </form>
        )
      ) : null}
      {shareOpen ? (
        <div style={{ marginTop: "10px", display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" style={BTN} onClick={copy}>{copied ? "Link copied" : "Copy link"}</button>
          <a style={BTN} target="_blank" rel="noopener noreferrer" href={linkedInShareUrl(typeof window === "undefined" ? "" : url())}>LinkedIn</a>
          <a style={BTN} target="_blank" rel="noopener noreferrer" href={xShareUrl(typeof window === "undefined" ? "" : url(), line)}>X</a>
          {canNative ? <button type="button" style={BTN} onClick={nativeShare}>More...</button> : null}
        </div>
      ) : null}
    </div>
  );
}
