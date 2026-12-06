import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/session";
import { APNS_COOKIE, parseApnsCookie } from "@/lib/ios-push-core";
import { deleteIosToken } from "@/lib/ios-push";

async function logout(req: NextRequest) {
  // iPhone app: stop pushing to this phone once its customer signs out. Only the
  // token this WebView turned on, only that customer's row; never blocks the logout.
  const apns = parseApnsCookie(req.cookies.get(APNS_COOKIE)?.value);
  // The cookie names the customer who turned it on (set only by our own server).
  if (apns) {
    await deleteIosToken(apns.userId, apns.token).catch((e) =>
      console.error("logout: APNs token delete failed", e instanceof Error ? e.message : e)
    );
  }
  // 303 so a form POST lands on /login as a GET
  const res = NextResponse.redirect(new URL("/login", req.url), 303);
  res.cookies.delete(SESSION_COOKIE);
  if (apns) res.cookies.delete(APNS_COOKIE);
  return res;
}

export const POST = logout;
/** GET supported so internal redirects (e.g. orphaned session) can clear too. */
export const GET = logout;
