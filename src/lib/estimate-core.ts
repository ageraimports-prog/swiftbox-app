/**
 * "Check my cost" — the website calculator's estimate, shown in the app.
 *
 * Every figure, label and sentence comes from the website's GET /api/estimate
 * (swiftboxtt.com — the same calculation and wording as swiftboxtt.com/calculator).
 * This app holds NO rate, tariff or formula: it only checks that an answer has
 * the expected shape and shows it. An answer that doesn't is treated as
 * "unavailable", never shown half-read.
 *
 * Pure, browser-safe (the screen uses the types; the server half is estimate.ts).
 */

export type EstimateLine = { label: string; note: string | null; ttd: string; usd: string };

export type EstimateGroup = {
  key: "swiftbox" | "government";
  title: string;
  subtotal: { ttd: string; usd: string };
  lines: EstimateLine[];
};

export type Estimate = {
  category: string;
  weight: number;
  chargeableWeight: number;
  destination: "trinidad" | "tobago";
  total: { ttd: string; usd: string; ttdAmount: number };
  tobago: { label: string; ttd: string } | null;
  split: { swiftboxPct: number; govPct: number; note: string };
  groups: EstimateGroup[];
  summary: string;
  disclaimer: string;
};

export type EstimateCategory = {
  name: string;
  dutyLabel: string;
  vatExempt: boolean;
  optExempt: boolean;
  notice: string | null;
};

export type EstimateOptions = {
  rateLine: string;
  weightPresets: number[];
  defaultCategory: string;
  popular: { name: string; label: string }[];
  categories: EstimateCategory[];
  delivery: { value: "trinidad" | "tobago"; label: string; note: string }[];
  weightHint: string;
  valueHint: string;
  weightError: string;
  valueError: string;
};

export type EstimateInput = { item: string; weight: string; value: string; to: "trinidad" | "tobago" };

export type EstimateFieldError = { field: "item" | "weight" | "value" | "to"; message: string };

const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const money = (v: unknown) => isObj(v) && isStr(v.ttd) && isStr(v.usd);

function isLine(v: unknown): v is EstimateLine {
  return isObj(v) && isStr(v.label) && (v.note === null || isStr(v.note)) && isStr(v.ttd) && isStr(v.usd);
}

function isGroup(v: unknown): v is EstimateGroup {
  return (
    isObj(v) &&
    (v.key === "swiftbox" || v.key === "government") &&
    isStr(v.title) &&
    money(v.subtotal) &&
    Array.isArray(v.lines) &&
    v.lines.length > 0 &&
    v.lines.every(isLine)
  );
}

/**
 * Copies a website answer into an Estimate, field by field, or null when the
 * shape is wrong. Only the listed fields are kept, so nothing else the website
 * might ever add could reach the screen.
 */
export function readEstimate(v: unknown): Estimate | null {
  if (!isObj(v) || v.ok !== true || !isObj(v.estimate)) return null;
  const e = v.estimate;
  const total = e.total;
  const split = e.split;
  if (
    !isStr(e.category) ||
    !isNum(e.weight) ||
    !isNum(e.chargeableWeight) ||
    (e.destination !== "trinidad" && e.destination !== "tobago") ||
    !isObj(total) ||
    !isStr(total.ttd) ||
    !isStr(total.usd) ||
    !isNum(total.ttdAmount) ||
    !(e.tobago === null || (isObj(e.tobago) && isStr(e.tobago.label) && isStr(e.tobago.ttd))) ||
    !isObj(split) ||
    !isNum(split.swiftboxPct) ||
    !isNum(split.govPct) ||
    !isStr(split.note) ||
    !Array.isArray(e.groups) ||
    e.groups.length !== 2 ||
    !e.groups.every(isGroup) ||
    !isStr(e.summary) ||
    !isStr(e.disclaimer)
  ) {
    return null;
  }
  const tobago = e.tobago as { label: string; ttd: string } | null;
  return {
    category: e.category,
    weight: e.weight,
    chargeableWeight: e.chargeableWeight,
    destination: e.destination,
    total: { ttd: total.ttd, usd: total.usd, ttdAmount: total.ttdAmount },
    tobago: tobago ? { label: tobago.label, ttd: tobago.ttd } : null,
    split: { swiftboxPct: split.swiftboxPct, govPct: split.govPct, note: split.note },
    groups: (e.groups as EstimateGroup[]).map((g) => ({
      key: g.key,
      title: g.title,
      subtotal: { ttd: g.subtotal.ttd, usd: g.subtotal.usd },
      lines: g.lines.map((l) => ({ label: l.label, note: l.note, ttd: l.ttd, usd: l.usd })),
    })),
    summary: e.summary,
    disclaimer: e.disclaimer,
  };
}

/** The website's refusal of an input ({ ok:false, error:{ field, message } }), or null. */
export function readFieldError(v: unknown): EstimateFieldError | null {
  if (!isObj(v) || v.ok !== false || !isObj(v.error)) return null;
  const { field, message } = v.error;
  if ((field === "item" || field === "weight" || field === "value" || field === "to") && isStr(message)) {
    return { field, message };
  }
  return null;
}

export function readOptions(v: unknown): EstimateOptions | null {
  if (!isObj(v)) return null;
  const cats = v.categories;
  if (
    !isStr(v.rateLine) ||
    !Array.isArray(v.weightPresets) ||
    !v.weightPresets.every(isNum) ||
    !isStr(v.defaultCategory) ||
    !Array.isArray(v.popular) ||
    !Array.isArray(cats) ||
    cats.length === 0 ||
    !Array.isArray(v.delivery) ||
    !isStr(v.weightHint) ||
    !isStr(v.valueHint) ||
    !isStr(v.weightError) ||
    !isStr(v.valueError)
  ) {
    return null;
  }
  const categories: EstimateCategory[] = [];
  for (const c of cats) {
    if (!isObj(c) || !isStr(c.name) || !isStr(c.dutyLabel)) return null;
    categories.push({
      name: c.name,
      dutyLabel: c.dutyLabel,
      vatExempt: c.vatExempt === true,
      optExempt: c.optExempt === true,
      notice: isStr(c.notice) ? c.notice : null,
    });
  }
  const names = new Set(categories.map((c) => c.name));
  if (!names.has(v.defaultCategory)) return null;
  const delivery = v.delivery
    .filter((d): d is Record<string, unknown> => isObj(d) && (d.value === "trinidad" || d.value === "tobago") && isStr(d.label) && isStr(d.note))
    .map((d) => ({ value: d.value as "trinidad" | "tobago", label: d.label as string, note: d.note as string }));
  if (delivery.length !== 2) return null;
  return {
    rateLine: v.rateLine,
    weightPresets: v.weightPresets as number[],
    defaultCategory: v.defaultCategory,
    popular: v.popular
      .filter((p): p is Record<string, unknown> => isObj(p) && isStr(p.name) && isStr(p.label) && names.has(p.name))
      .map((p) => ({ name: p.name as string, label: p.label as string })),
    categories,
    delivery,
    weightHint: v.weightHint,
    valueHint: v.valueHint,
    weightError: v.weightError,
    valueError: v.valueError,
  };
}

/** A plain decimal ("5", "0.5"); the website refuses anything else too. */
const DECIMAL = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

/** The number the customer typed, or null while it isn't one yet. */
export function decimalOf(raw: string): number | null {
  const s = raw.trim();
  if (!DECIMAL.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Both fields hold something the website would accept (weight > 0, value ≥ US$1). */
export function inputReady(input: EstimateInput): boolean {
  const w = decimalOf(input.weight);
  const v = decimalOf(input.value);
  return input.item.trim() !== "" && w !== null && w > 0 && v !== null && v >= 1;
}

/** Query string for the website (and for this app's own /api/estimate). */
export function estimateQuery(input: EstimateInput): string {
  const q = new URLSearchParams();
  q.set("item", input.item);
  q.set("w", String(decimalOf(input.weight) ?? input.weight.trim()));
  q.set("v", String(decimalOf(input.value) ?? input.value.trim()));
  q.set("to", input.to);
  return q.toString();
}

/** "5 lb → billed as 6 lb — …" under the weight box, as the website words it. */
export function weightHintFor(weight: number | null, chargeable: number | null, fallback: string): string {
  if (weight === null || weight <= 0 || chargeable === null) return fallback;
  const tail = " — actual weight, rounded up to the next pound. No dimensional weight.";
  return weight !== chargeable ? `${weight} lb → billed as ${chargeable} lb${tail}` : `Billed as ${chargeable} lb${tail}`;
}

export const UNAVAILABLE_TEXT = "The calculator is unavailable right now, please try again.";
