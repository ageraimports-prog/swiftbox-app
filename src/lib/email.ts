import nodemailer, { type Transporter } from "nodemailer";

/**
 * Transactional email via the cPanel mailbox (SMTP_* env vars).
 *
 * Transport (ported from the Admin repo's proven config):
 *   - port 465 → secure: true   (implicit TLS)
 *   - port 587 → secure: false  + STARTTLS (requireTLS)
 *
 * cPanel sender-verify gotcha: the server rejects mail whose envelope MAIL FROM
 * isn't a real local mailbox. SMTP_FROM's display address (noreply@) may not
 * exist as a mailbox, so the envelope sender is set to SMTP_USER (the
 * authenticated mailbox, info@) while the visible "From" header stays SMTP_FROM.
 * Same domain, so SPF stays aligned.
 *
 * Not marked "server-only" so the transport can be verified in isolation from a
 * script; it is only ever imported from server code in the app.
 */

let cached: Transporter | null = null;

export function getTransport(): Transporter {
  if (cached) return cached;

  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT ?? 465);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) {
    throw new Error("SMTP_HOST / SMTP_USER / SMTP_PASS are not configured");
  }

  cached = nodemailer.createTransport({
    host,
    port,
    secure: port === 465, // 465 = implicit TLS; 587 = STARTTLS (below)
    requireTLS: port === 587,
    auth: { user, pass },
  });
  return cached;
}

/** Confirms the SMTP credentials/connection are valid. */
export function verifyTransport(): Promise<true> {
  return getTransport().verify();
}

// The password reset email moved to the admin (Resend) on 2026-12-09 — see
// src/lib/password-reset-request.ts. This transport is left for the app's other
// SMTP emails (account deletion, Buy For Me).
