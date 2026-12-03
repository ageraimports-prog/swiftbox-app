import "server-only";
import {
  estimateQuery,
  readEstimate,
  readFieldError,
  readOptions,
  type Estimate,
  type EstimateFieldError,
  type EstimateInput,
  type EstimateOptions,
} from "@/lib/estimate-core";

/**
 * Server half of "Check my cost": asks the website's GET /api/estimate and
 * /api/estimate/options (swiftboxtt.com — the calculator's own maths and
 * wording). Server to server, so the browser never calls the website and no
 * rate is in the app's bundle. Any failure — no answer within 6 s, an error
 * status, a body of the wrong shape — is "unavailable"; nothing is guessed or
 * kept from an earlier answer.
 *
 * ESTIMATE_API_URL overrides the website origin (local checks only).
 */
const BASE = () => (process.env.ESTIMATE_API_URL || "https://swiftboxtt.com").replace(/\/+$/, "");
const TIMEOUT_MS = 6000;

async function getJson(path: string): Promise<{ status: number; body: unknown } | null> {
  try {
    const res = await fetch(`${BASE()}${path}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body };
  } catch {
    return null;
  }
}

export async function fetchEstimateOptions(): Promise<EstimateOptions | null> {
  const r = await getJson("/api/estimate/options");
  if (!r || r.status !== 200) return null;
  return readOptions(r.body);
}

export type EstimateAnswer =
  | { kind: "estimate"; estimate: Estimate }
  | { kind: "invalid"; error: EstimateFieldError }
  | { kind: "unavailable" };

export async function fetchEstimate(input: EstimateInput): Promise<EstimateAnswer> {
  const r = await getJson(`/api/estimate?${estimateQuery(input)}`);
  if (!r) return { kind: "unavailable" };
  if (r.status === 200) {
    const estimate = readEstimate(r.body);
    return estimate ? { kind: "estimate", estimate } : { kind: "unavailable" };
  }
  if (r.status === 400) {
    const error = readFieldError(r.body);
    return error ? { kind: "invalid", error } : { kind: "unavailable" };
  }
  return { kind: "unavailable" };
}

/** The picker's free-text fallback ("sneakers" → the shoes row); null on no match or any failure. */
export async function findEstimateCategory(text: string): Promise<string | null> {
  const r = await getJson(`/api/estimate/options?find=${encodeURIComponent(text.slice(0, 100))}`);
  if (!r || r.status !== 200 || typeof r.body !== "object" || r.body === null) return null;
  const match = (r.body as { match?: unknown }).match;
  return typeof match === "string" ? match : null;
}
