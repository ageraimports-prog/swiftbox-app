import "server-only";
import { fetchEstimate } from "@/lib/estimate";
import type { EstimateFieldError, EstimateInput } from "@/lib/estimate-core";
import {
  DEFAULT_OCEAN_RATE_CARD,
  oceanLandedQuote,
  oceanShippingOnlyQuote,
  parseOceanRateCard,
  type OceanLandedQuote,
  type OceanQuote,
  type OceanRateCard,
} from "@/lib/ocean-estimate-core";

/**
 * Server half of Ocean's "Check my cost": the admin's ocean rate card, and the
 * orchestration that turns it plus the website's air estimate into the full
 * landed quote (ocean-estimate-core.ts does the pure arithmetic; this file
 * only makes the two network calls). ESTIMATE_API_URL / ADMIN_URL override
 * the origins (local checks only).
 */

const OCEAN_RATES_URL = () =>
  `${(process.env.ADMIN_URL || "https://admin.swiftboxtt.com").replace(/\/+$/, "")}/api/public/ocean-rates`;
const REVALIDATE_MS = 5 * 60 * 1000;
const FAILURE_MEMO_MS = 60_000;
const TIMEOUT_MS = 2500;

let memo: { card: OceanRateCard; until: number } | null = null;
let failedUntil = 0;

/**
 * The admin's ocean rate card. Cached 5 minutes; a failure is memoised for
 * 60 s so a flaky admin isn't hit on every request. Falls back to the
 * approved defaults (`DEFAULT_OCEAN_RATE_CARD`) so the customer still gets an
 * estimate — the rate itself is never guessed beyond what Brent approved.
 */
export async function fetchOceanRateCard(): Promise<OceanRateCard> {
  const now = Date.now();
  if (memo && memo.until > now) return memo.card;
  if (failedUntil > now) return DEFAULT_OCEAN_RATE_CARD;
  try {
    const res = await fetch(OCEAN_RATES_URL(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json().catch(() => null);
    const card = parseOceanRateCard(body);
    if (!card) throw new Error("ocean rate card missing a field");
    memo = { card, until: now + REVALIDATE_MS };
    return card;
  } catch {
    failedUntil = now + FAILURE_MEMO_MS;
    return DEFAULT_OCEAN_RATE_CARD;
  }
}

export type OceanEstimateInput = {
  item: string;
  value: string;
  to: "trinidad" | "tobago";
  packages: number;
  consolidated: boolean;
};

export type OceanEstimateAnswer =
  | { kind: "landed"; quote: OceanLandedQuote }
  | { kind: "shipping-only"; quote: OceanQuote; customsUnavailable: boolean }
  | { kind: "invalid"; error: EstimateFieldError };

/**
 * Ocean's full "Check my cost" answer for a given total weight: the
 * shipping-only quote always (freight, Admin fee, Brokerage — priced off the
 * admin's own ocean rate card), plus Insurance, Customs duty and VAT from the
 * website's air estimate once an item and a declared value are both given.
 * Mirrors `fetchEstimate`'s own rule: an air outage falls back to
 * shipping-only with `customsUnavailable: true` — never a stale or invented
 * duty/VAT figure.
 */
export async function fetchOceanEstimate(weightLb: number, input: OceanEstimateInput): Promise<OceanEstimateAnswer> {
  const rateCard = await fetchOceanRateCard();
  const shipping = oceanShippingOnlyQuote(weightLb, input.packages, input.consolidated, rateCard);

  if (input.item.trim() === "" || input.value.trim() === "") {
    return { kind: "shipping-only", quote: shipping, customsUnavailable: false };
  }

  const airInput: EstimateInput = { item: input.item, weight: String(weightLb), value: input.value, to: input.to };
  const air = await fetchEstimate(airInput);
  if (air.kind === "invalid") return { kind: "invalid", error: air.error };
  if (air.kind === "unavailable") return { kind: "shipping-only", quote: shipping, customsUnavailable: true };

  const quote = oceanLandedQuote(weightLb, input.packages, input.consolidated, air.estimate, rateCard);
  return { kind: "landed", quote };
}
