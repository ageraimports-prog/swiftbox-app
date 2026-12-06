import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import {
  APNS_COOKIE,
  apnsCookieValue,
  normalizeApnsEnvironment,
  normalizeApnsToken,
  parseApnsCookie,
} from "@/lib/ios-push-core";
import { deleteIosToken, iosPushReady, iosTokenEnabled, saveIosToken } from "@/lib/ios-push";

/**
 * This iPhone's push token (the Swiftbox App Store app only — browsers and the
 * Android app never call it). Session required; every write is the signed-in
 * customer's own row.
 *
 *   GET    → { available, enabled }   available = admin migration 123 has run
 *   POST   { token, environment?, mode: "enable" | "refresh" } → { ok, stored }
 *          enable  = the customer tapped Enable (store it, remember it in the cookie)
 *          refresh = app start with permission already granted: accepted ONLY while
 *                    the cookie names this customer (never subscribes someone who
 *                    did not tap Enable on this phone)
 *   DELETE { token? } → { ok }  toggle off: the token from the body or the cookie
 *
 * Every failure is quiet for the customer: before 123 runs nothing is stored and
 * the controls stay hidden (GET answers available:false).
 */

export const dynamic = "force-dynamic";

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 365 * 24 * 60 * 60,
};

function isJson(req: NextRequest): boolean {
  return (req.headers.get("content-type") ?? "").toLowerCase().includes("application/json");
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  try {
    if (!(await iosPushReady())) return NextResponse.json({ available: false, enabled: false });
    const cookie = parseApnsCookie(req.cookies.get(APNS_COOKIE)?.value);
    const enabled =
      !!cookie && cookie.userId === session.id && (await iosTokenEnabled(session.id, cookie.token));
    return NextResponse.json({ available: true, enabled });
  } catch (e) {
    console.error("ios-token GET failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ available: false, enabled: false });
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!isJson(req)) return NextResponse.json({ error: "JSON required" }, { status: 415 });

  let body: { token?: unknown; environment?: unknown; mode?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const token = normalizeApnsToken(body.token);
  if (!token) return NextResponse.json({ error: "Bad token" }, { status: 422 });
  const environment = normalizeApnsEnvironment(body.environment);
  const cookie = parseApnsCookie(req.cookies.get(APNS_COOKIE)?.value);

  if (body.mode === "refresh") {
    // Only a phone this customer turned on themselves.
    if (!cookie || cookie.userId !== session.id) {
      return NextResponse.json({ ok: true, stored: false, reason: "not_enabled" });
    }
  }

  try {
    const saved = await saveIosToken(session.id, token, environment);
    if (!saved.ready) return NextResponse.json({ ok: true, stored: false, reason: "not_ready" });
    // iOS can hand the app a new token (restore, reinstall): drop the old one.
    if (cookie && cookie.userId === session.id && cookie.token !== token) {
      await deleteIosToken(session.id, cookie.token).catch(() => undefined);
    }
    const res = NextResponse.json({ ok: true, stored: true });
    res.cookies.set(APNS_COOKIE, apnsCookieValue(session.id, token), COOKIE_OPTS);
    return res;
  } catch (e) {
    console.error("ios-token POST failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: "Couldn't turn on notifications. Please try again." }, { status: 503 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  let bodyToken: string | null = null;
  if (isJson(req)) {
    try {
      bodyToken = normalizeApnsToken((await req.json())?.token);
    } catch {
      bodyToken = null;
    }
  }
  const cookie = parseApnsCookie(req.cookies.get(APNS_COOKIE)?.value);
  const tokens = new Set<string>();
  if (bodyToken) tokens.add(bodyToken);
  if (cookie && cookie.userId === session.id) tokens.add(cookie.token);
  try {
    for (const t of tokens) await deleteIosToken(session.id, t);
  } catch (e) {
    console.error("ios-token DELETE failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: "Couldn't turn off notifications. Please try again." }, { status: 503 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(APNS_COOKIE);
  return res;
}
