import { describe, expect, it } from "vitest";
import { oceanCalculatorQuote } from "./ocean-estimate-core";

describe("oceanCalculatorQuote — the required examples", () => {
  it("3 lb, 1 package = US$21.90", () => {
    const q = oceanCalculatorQuote(3, 1, false);
    expect(q.minApplied).toBe(true);
    expect(q.totalUsd).toBeCloseTo(21.9, 2);
  });

  it("50 lb, 1 package = US$77.50", () => {
    const q = oceanCalculatorQuote(50, 1, false);
    expect(q.minApplied).toBe(false);
    expect(q.totalUsd).toBeCloseTo(77.5, 2);
  });

  it("4 packages, 8 lb total, Consolidated Billing ON = US$37.90", () => {
    const q = oceanCalculatorQuote(8, 4, true);
    expect(q.consolidated).toBe(true);
    expect(q.assumedEvenSplit).toBe(true);
    expect(q.minApplied).toBe(true);
    expect(q.totalUsd).toBeCloseTo(37.9, 2);
  });

  it("6 packages, 60 lb total, Consolidated Billing ON = US$107.40", () => {
    const q = oceanCalculatorQuote(60, 6, true);
    expect(q.minApplied).toBe(false);
    expect(q.totalUsd).toBeCloseTo(107.4, 2);
  });

  it("4 packages, 8 lb total, Consolidated Billing OFF = US$87.60 (each bills on its own)", () => {
    const q = oceanCalculatorQuote(8, 4, false);
    expect(q.consolidated).toBe(false);
    expect(q.minApplied).toBe(true);
    expect(q.totalUsd).toBeCloseTo(87.6, 2);
  });
});

describe("oceanCalculatorQuote — shape", () => {
  it("names the freight line and both fee lines, never multiplying a stored amount out", () => {
    const q = oceanCalculatorQuote(8, 4, true);
    expect(q.lines.map((l) => l.label)).toEqual(["Freight", "Admin fee", "Brokerage"]);
    expect(q.lines.every((l) => typeof l.basis === "string" && l.basis.length > 0)).toBe(true);
  });

  it("carries no fuel or online purchase tax line, ever", () => {
    const q = oceanCalculatorQuote(8, 4, true);
    expect(q.lines.some((l) => /fuel|purchase tax|opt/i.test(l.label))).toBe(false);
  });

  it("a single package ignores the Consolidated Billing flag (same total either way)", () => {
    const on = oceanCalculatorQuote(3, 1, true);
    const off = oceanCalculatorQuote(3, 1, false);
    expect(on.totalUsd).toBe(off.totalUsd);
  });

  it("states the even-split assumption only with more than one package", () => {
    expect(oceanCalculatorQuote(3, 1, false).assumedEvenSplit).toBe(false);
    expect(oceanCalculatorQuote(10, 2, true).assumedEvenSplit).toBe(true);
  });

  it("tier boundaries carry through to the calculator (2→3 and 5→6 packages)", () => {
    const two = oceanCalculatorQuote(20, 2, true);
    const three = oceanCalculatorQuote(30, 3, true);
    const five = oceanCalculatorQuote(50, 5, true);
    const six = oceanCalculatorQuote(60, 6, true);
    const feesOf = (q: ReturnType<typeof oceanCalculatorQuote>) => q.lines.filter((l) => l.label !== "Freight").reduce((a, l) => a + l.usd, 0);
    expect(feesOf(two)).toBeCloseTo(16, 2); // 2 × US$8
    expect(feesOf(three)).toBeCloseTo(18, 2); // 3 × US$6
    expect(feesOf(five)).toBeCloseTo(30, 2); // 5 × US$6
    expect(feesOf(six)).toBeCloseTo(24, 2); // 6 × US$4
  });
});
