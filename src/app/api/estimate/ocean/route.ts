import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { fetchOceanEstimate } from "@/lib/ocean-estimate";

/**
 * GET /api/estimate/ocean?item=&w=&v=&to=&packages=&consolidated=
 *
 * Ocean mode of "Check my cost" (signed-in customers): the Swiftbox shipping
 * estimate always (freight, Admin fee, Brokerage — priced off the admin's own
 * ocean rate card), plus Insurance, Customs duty and VAT read from the
 * website's air estimate (src/lib/estimate.ts, unmodified) once `item` and
 * `v` are both given. No fuel line, no Online Purchase Tax, ever.
 */
export const dynamic = "force-dynamic";

const WINDOW_MS = 60_000;
const LIMIT = 90;
const hits = new Map<number, { start: number; count: number }>();

function allowed(userId: number): boolean {
  const now = Date.now();
  if (hits.size > 2000) for (const [k, v] of hits) if (now - v.start >= WINDOW_MS) hits.delete(k);
  const e = hits.get(userId);
  if (!e || now - e.start >= WINDOW_MS) {
    hits.set(userId, { start: now, count: 1 });
    return true;
  }
  e.count += 1;
  return e.count <= LIMIT;
}

const noStore = { "Cache-Control": "no-store" };
const DECIMAL = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
const MAX_WEIGHT_LB = 2000;

function parseWeight(raw: string | null): number | null {
  const s = (raw ?? "").trim();
  if (!DECIMAL.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n <= MAX_WEIGHT_LB ? n : null;
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!allowed(session.id)) {
    return NextResponse.json(
      { ok: false, error: { field: null, message: "Too many requests — try again in a minute." } },
      { status: 429, headers: noStore }
    );
  }

  const q = req.nextUrl.searchParams;
  const weight = parseWeight(q.get("w"));
  if (weight === null) {
    return NextResponse.json(
      { ok: false, error: { field: "weight", message: "Enter a weight greater than 0 lb." } },
      { status: 400, headers: noStore }
    );
  }
  const packages = Math.max(1, Math.min(50, Math.floor(Number(q.get("packages")) || 1)));
  const consolidated = q.get("consolidated") === "1" || q.get("consolidated") === "true";
  const to = q.get("to") === "tobago" ? "tobago" : "trinidad";

  const answer = await fetchOceanEstimate(weight, {
    item: q.get("item") ?? "",
    value: q.get("v") ?? "",
    to,
    packages,
    consolidated,
  });

  if (answer.kind === "invalid") {
    return NextResponse.json({ ok: false, error: answer.error }, { status: 400, headers: noStore });
  }
  if (answer.kind === "landed") {
    return NextResponse.json({ ok: true, mode: "landed", quote: answer.quote }, { headers: noStore });
  }
  return NextResponse.json(
    { ok: true, mode: "shipping-only", quote: answer.quote, customsUnavailable: answer.customsUnavailable },
    { headers: noStore }
  );
}
