import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { parseDeliveryCode } from "@/lib/delivery-code-core";
import { listMyDeliveryCodes, sendDeliveryCodeToAdmin } from "@/lib/delivery-code";

export const dynamic = "force-dynamic";

const PLAY_DEMO_AC = "0364";

/** GET — the signed-in customer's own recent delivery codes. */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await listMyDeliveryCodes(session.id), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Couldn't load your delivery codes." }, { status: 500 });
  }
}

/**
 * POST { tracking, code } — the customer's delivery code for a package on its
 * way to us. The user id comes ONLY from the session; the admin saves the code
 * and passes it on. The Play demo account is a dry run: checked, answered ok,
 * nothing sent.
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const parsed = parseDeliveryCode(body);
  if (!parsed.ok) return NextResponse.json({ errors: parsed.errors }, { status: 422 });
  if (session.ac === PLAY_DEMO_AC) return NextResponse.json({ ok: true, repeat: false });

  const r = await sendDeliveryCodeToAdmin(session.id, parsed.value.tracking, parsed.value.code);
  if (r.ok) return NextResponse.json({ ok: true, repeat: r.repeat });
  if (r.kind === "invalid") return NextResponse.json({ errors: r.errors }, { status: 422 });
  const status = r.kind === "not_ready" ? 503 : r.kind === "too_many" ? 429 : 502;
  return NextResponse.json({ error: r.error }, { status });
}
