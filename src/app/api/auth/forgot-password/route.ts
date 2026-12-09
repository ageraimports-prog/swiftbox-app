import { NextResponse } from "next/server";
import { requestPasswordResetEmail } from "@/lib/password-reset-request";

/**
 * Process-level rate limit (good enough at this scale): one reset email per
 * email address per 5 minutes. Resets when the serverless instance recycles.
 */
const lastSent = new Map<string, number>();
const RATE_MS = 5 * 60 * 1000;

/** Deliberately loose — this rejects blanks and obvious typos, nothing more. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  let email = "";
  try {
    const body = await req.json();
    email = String(body?.email ?? "").trim();
  } catch {
    /* treat as empty */
  }

  /**
   * A missing or malformed address is a CLIENT error and must say so. It used
   * to fall through to { ok: true }, which told the customer a link had been
   * sent when nothing was ever sent — the blank-address "Check your email"
   * screen. Saying the address is malformed reveals nothing about who has an
   * account; that answer stays generic below.
   */
  if (!email) {
    return NextResponse.json(
      { ok: false, error: "Enter your email address." },
      { status: 400 }
    );
  }
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json(
      { ok: false, error: "That doesn’t look like a valid email address." },
      { status: 400 }
    );
  }

  /**
   * The ADMIN writes the reset token and sends the email through Resend
   * (2026-12-09). Until then this route sent it over the cPanel mailbox and
   * answered { ok: true } even when that send failed — every reset since the
   * 4 Dec info@ password change was refused with 535 and nobody was told.
   *
   * The customer still never learns whether the address has an account:
   * "no_account" and "sent" both answer ok. A send that did NOT go is logged as
   * an error here and in the admin; only the admin being unreachable (which
   * happens for any address) tells the customer to try again.
   */
  const key = email.toLowerCase();
  const now = Date.now();
  const prev = lastSent.get(key);
  if (prev && now - prev < RATE_MS) return NextResponse.json({ ok: true }); // already asked recently
  lastSent.set(key, now);

  const r = await requestPasswordResetEmail(email);
  if (r.outcome === "unreachable") {
    lastSent.delete(key);
    console.error("forgot-password: the admin could not be reached:", r.detail);
    return NextResponse.json(
      { ok: false, error: "We couldn't send the email right now. Please try again in a few minutes." },
      { status: 503 }
    );
  }
  if (r.outcome === "not_sent") {
    lastSent.delete(key); // allow a retry
    console.error("forgot-password: reset email NOT sent:", r.detail);
  } else if (r.outcome === "no_account") {
    console.warn("forgot-password: no member account for the address submitted");
  }
  return NextResponse.json({ ok: true });
}
