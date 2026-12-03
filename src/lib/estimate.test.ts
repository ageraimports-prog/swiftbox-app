import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  decimalOf,
  estimateQuery,
  inputReady,
  readEstimate,
  readFieldError,
  readOptions,
  weightHintFor,
} from "@/lib/estimate-core";
import { fetchEstimate, fetchEstimateOptions } from "@/lib/estimate";

/** The website's answer for All clothing, 5 lb, US$10, Trinidad (swiftboxtt.com/calculator). */
const ANCHOR = {
  ok: true,
  estimate: {
    category: "All clothing",
    weight: 5,
    chargeableWeight: 5,
    destination: "trinidad",
    total: { ttd: "TT$158.92", usd: "US$23.37", ttdAmount: 158.92 },
    tobago: null,
    split: { swiftboxPct: 72, govPct: 28, note: "Duty, OPT and VAT are collected for T&T Customs & Excise and passed on in full." },
    groups: [
      {
        key: "swiftbox",
        title: "Swiftbox charges",
        subtotal: { ttd: "TT$115.19", usd: "US$16.94" },
        lines: [
          { label: "Air freight — 5 lb × US$2.49", note: null, ttd: "TT$84.66", usd: "US$12.45" },
          { label: "Fuel surcharge (20%)", note: null, ttd: "TT$16.93", usd: "US$2.49" },
          { label: "Insurance", note: "…", ttd: "TT$13.60", usd: "US$2.00" },
        ],
      },
      {
        key: "government",
        title: "T&T Customs charges",
        subtotal: { ttd: "TT$43.73", usd: "US$6.43" },
        lines: [
          { label: "Customs duty (20%)", note: null, ttd: "TT$20.40", usd: "US$3.00" },
          { label: "Online Purchase Tax (7%)", note: null, ttd: "TT$7.14", usd: "US$1.05" },
          { label: "VAT (12.5%)", note: null, ttd: "TT$16.19", usd: "US$2.38" },
        ],
      },
    ],
    summary: "5 lb of All clothing, delivered to your door in Trinidad.",
    disclaimer: "Estimate only — a guide, not an invoice.",
  },
};

const OPTIONS = {
  version: 1,
  rateLine: "US$2.49/lb + 20% fuel",
  weightPresets: [1, 2, 5, 10],
  defaultCategory: "All clothing",
  popular: [{ name: "All clothing", label: "Clothing" }, { name: "Gone", label: "x" }],
  categories: [
    { name: "All clothing", dutyLabel: "20% duty", vatExempt: false, optExempt: false, notice: null },
    { name: "Laptops", dutyLabel: "Duty free", vatExempt: true, optExempt: true, notice: null },
  ],
  delivery: [
    { value: "trinidad", label: "Trinidad", note: "Included" },
    { value: "tobago", label: "Tobago", note: "TT$30 per delivery" },
  ],
  weightHint: "w",
  valueHint: "v",
  weightError: "we",
  valueError: "ve",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

describe("readEstimate", () => {
  it("reads the website's answer as is", () => {
    const e = readEstimate(ANCHOR);
    expect(e?.total.ttd).toBe("TT$158.92");
    expect(e?.groups[0].subtotal.ttd).toBe("TT$115.19");
    expect(e?.groups[1].subtotal.ttd).toBe("TT$43.73");
  });
  it("keeps only the listed fields (an extra figure never reaches the screen)", () => {
    const a = clone(ANCHOR) as Loose;
    a.estimate.cif = 15;
    a.estimate.groups[1].lines[0].customsValue = 15;
    const e = readEstimate(a);
    expect(JSON.stringify(e)).not.toMatch(/cif|customsValue/i);
  });
  it("refuses a wrong shape", () => {
    expect(readEstimate(null)).toBeNull();
    expect(readEstimate({ ok: false })).toBeNull();
    const a = clone(ANCHOR) as Loose;
    a.estimate.total.ttd = 158.92;
    expect(readEstimate(a)).toBeNull();
    const b = clone(ANCHOR) as Loose;
    b.estimate.groups.pop();
    expect(readEstimate(b)).toBeNull();
  });
  it("reads a field refusal", () => {
    expect(readFieldError({ ok: false, error: { field: "weight", message: "Enter a weight greater than 0 lb." } })).toEqual({
      field: "weight",
      message: "Enter a weight greater than 0 lb.",
    });
    expect(readFieldError({ ok: false, error: { code: "RATE_LIMITED" } })).toBeNull();
  });
});

describe("readOptions", () => {
  it("reads the choices and drops a popular chip with no category", () => {
    const o = readOptions(OPTIONS);
    expect(o?.categories).toHaveLength(2);
    expect(o?.popular.map((p) => p.name)).toEqual(["All clothing"]);
  });
  it("refuses options whose default is missing", () => {
    expect(readOptions({ ...OPTIONS, defaultCategory: "Nope" })).toBeNull();
  });
});

describe("input", () => {
  it("decimals only", () => {
    expect(decimalOf("2.5")).toBe(2.5);
    expect(decimalOf(".5")).toBe(0.5);
    expect(decimalOf("5abc")).toBeNull();
    expect(decimalOf("")).toBeNull();
  });
  it("ready only with weight > 0 and value ≥ US$1", () => {
    expect(inputReady({ item: "All clothing", weight: "5", value: "10", to: "trinidad" })).toBe(true);
    expect(inputReady({ item: "All clothing", weight: "0", value: "10", to: "trinidad" })).toBe(false);
    expect(inputReady({ item: "All clothing", weight: "5", value: "0.99", to: "trinidad" })).toBe(false);
  });
  it("query", () => {
    expect(estimateQuery({ item: "All clothing", weight: "2.30", value: "10", to: "tobago" })).toBe(
      "item=All+clothing&w=2.3&v=10&to=tobago"
    );
  });
  it("weight hint, as the website words it", () => {
    expect(weightHintFor(2.3, 3, "x")).toBe("2.3 lb → billed as 3 lb — actual weight, rounded up to the next pound. No dimensional weight.");
    expect(weightHintFor(5, 5, "x")).toBe("Billed as 5 lb — actual weight, rounded up to the next pound. No dimensional weight.");
    expect(weightHintFor(null, null, "fallback")).toBe("fallback");
  });
});

describe("fetchEstimate — never a figure of its own", () => {
  afterEach(() => vi.unstubAllGlobals());
  const respond = (status: number, body: unknown) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
  const input = { item: "All clothing", weight: "5", value: "10", to: "trinidad" as const };

  it("passes the website's estimate on", async () => {
    respond(200, ANCHOR);
    const a = await fetchEstimate(input);
    expect(a.kind === "estimate" && a.estimate.total.ttd).toBe("TT$158.92");
  });
  it("a field refusal", async () => {
    respond(400, { ok: false, error: { code: "BAD_WEIGHT", field: "weight", message: "Enter a weight greater than 0 lb." } });
    expect((await fetchEstimate(input)).kind).toBe("invalid");
  });
  it("unavailable on 500, 429, a wrong body or no answer", async () => {
    respond(500, {});
    expect((await fetchEstimate(input)).kind).toBe("unavailable");
    respond(429, { ok: false, error: { code: "RATE_LIMITED", message: "x" } });
    expect((await fetchEstimate(input)).kind).toBe("unavailable");
    respond(200, { ok: true, estimate: { total: 1 } });
    expect((await fetchEstimate(input)).kind).toBe("unavailable");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    expect((await fetchEstimate(input)).kind).toBe("unavailable");
    expect(await fetchEstimateOptions()).toBeNull();
  });
});

describe("no rate lives in the app", () => {
  it("the calculator files carry no rate, tariff or formula", () => {
    for (const f of [
      "src/lib/estimate-core.ts",
      "src/lib/estimate.ts",
      "src/app/api/estimate/route.ts",
      "src/app/dashboard/calculator/CostCalculator.tsx",
      "src/app/dashboard/calculator/page.tsx",
    ]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/2\.49|1\.99|6\.8\b|0\.125|0\.07\b|12\.5|TTD_RATE|cif/i);
      expect(src, f).not.toMatch(/buy for me|ocean|foreign transaction|bank (fee|charge)|card fee/i);
    }
  });
});
