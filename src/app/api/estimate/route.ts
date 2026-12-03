import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { fetchEstimate, findEstimateCategory } from "@/lib/estimate";

/**
 * GET /api/estimate?item=&w=&v=&to=  — "Check my cost" (signed-in customers).
 * GET /api/estimate?find=sneakers   — the picker's free-text fallback.
 *
 * Asks the website's calculator (src/lib/estimate.ts) and passes its answer
 * on: { ok:true, estimate } | 400 { ok:false, error:{ field, message } } |
 * 503 { ok:false, unavailable:true }. Nothing is stored.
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
  const find = q.get("find");
  if (find !== null) {
    return NextResponse.json({ match: find.trim() ? await findEstimateCategory(find) : null }, { headers: noStore });
  }

  const to = q.get("to") === "tobago" ? "tobago" : "trinidad";
  const answer = await fetchEstimate({
    item: q.get("item") ?? "",
    weight: q.get("w") ?? "",
    value: q.get("v") ?? "",
    to,
  });
  if (answer.kind === "estimate") return NextResponse.json({ ok: true, estimate: answer.estimate }, { headers: noStore });
  if (answer.kind === "invalid") return NextResponse.json({ ok: false, error: answer.error }, { status: 400, headers: noStore });
  return NextResponse.json({ ok: false, unavailable: true }, { status: 503, headers: noStore });
}
