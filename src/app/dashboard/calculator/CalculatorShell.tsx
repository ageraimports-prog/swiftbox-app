"use client";

import * as React from "react";
import CostCalculator from "./CostCalculator";
import OceanCalculator from "./OceanCalculator";
import TryAgain from "./TryAgain";
import { OCEAN_OPEN_NOW, OCEAN_SCHEDULE } from "@/lib/ocean-copy";
import { UNAVAILABLE_TEXT, type EstimateInput, type EstimateOptions } from "@/lib/estimate-core";

/* ──────────────────────────────────────────────────────────────────────────
   The segmented Air/Ocean switch that sits above "Check my cost". Air keeps
   its existing calculator and wording untouched (CostCalculator.tsx,
   estimate-core.ts, estimate.ts, the /api/estimate route — none of this
   changes them, byte for byte). Ocean's shipping cost is priced locally
   (OceanCalculator.tsx); its duty, VAT and insurance come from this app's own
   GET /api/estimate/ocean, which reads the website's air estimate server to
   server (ocean-estimate.ts) — the browser still never calls swiftboxtt.com
   directly.
   ────────────────────────────────────────────────────────────────────────── */

type Mode = "air" | "ocean";
const MODES: { value: Mode; label: string }[] = [
  { value: "air", label: "Air" },
  { value: "ocean", label: "Ocean" },
];

export default function CalculatorShell({
  options,
  initial,
  initialModeParam,
}: {
  options: EstimateOptions | null;
  initial: EstimateInput;
  /** The page's own ?mode= value, read server-side so this file never hardcodes it. */
  initialModeParam: string;
}) {
  const [mode, setMode] = React.useState<Mode>(() => (MODES.some((m) => m.value === initialModeParam) ? (initialModeParam as Mode) : "air"));

  return (
    <div className="flex flex-col gap-5">
      <fieldset>
        <legend className="sr-only">Shipping method</legend>
        <div className="flex gap-1.5 rounded-lg bg-ink p-1.5">
          {MODES.map((m) => (
            <label key={m.value} className="relative flex-1">
              <input
                type="radio"
                name="calc-mode"
                className="peer sr-only"
                checked={mode === m.value}
                onChange={() => setMode(m.value)}
              />
              <span className="flex min-h-[48px] cursor-pointer items-center justify-center rounded-md px-2 text-sm font-semibold text-muted-dark transition-colors peer-checked:bg-ink-2 peer-checked:text-mist peer-checked:ring-1 peer-checked:ring-green/40 peer-focus-visible:ring-2 peer-focus-visible:ring-green">
                {m.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {mode === "air" ? (
        <>
          <p className="text-sm leading-relaxed text-muted-dark">
            Freight, fuel, insurance, duty and VAT — what a package will cost to your door, in TT$ and US$.
          </p>
          {options && (
            <p className="inline-flex w-fit rounded-full border border-mist/10 bg-ink-2 px-3.5 py-1.5 text-[13px] font-semibold text-mist">
              {options.rateLine}
            </p>
          )}
          {options ? (
            <CostCalculator options={options} initial={initial} />
          ) : (
            <section role="alert" className="rounded-lg border border-mist/10 bg-ink-2 p-5 text-center">
              <p className="text-sm font-semibold text-mist">{UNAVAILABLE_TEXT}</p>
              <TryAgain />
            </section>
          )}
        </>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-muted-dark">
            Shipping by sea — freight, fees, insurance, duty and VAT, in TT$ and US$. No fuel surcharge and no
            7% online purchase tax on Ocean.
          </p>
          <p className="text-sm leading-relaxed text-muted-dark">
            {OCEAN_OPEN_NOW} {OCEAN_SCHEDULE}
          </p>
          <OceanCalculator options={options} initial={initial} />
        </>
      )}
    </div>
  );
}
