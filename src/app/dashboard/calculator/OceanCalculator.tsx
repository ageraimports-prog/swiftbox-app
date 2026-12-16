"use client";

import * as React from "react";
import { oceanCalculatorQuote, type OceanQuote } from "@/lib/ocean-estimate-core";
import { OCEAN_RATE_LINE } from "@/lib/ocean-rate";

/* ──────────────────────────────────────────────────────────────────────────
   Ocean mode of "Check my cost": total weight + number of packages + a
   Consolidated Billing switch, priced entirely by src/lib/ocean-estimate-core
   (no network call — unlike Air, which still asks swiftboxtt.com). Shows only
   the Swiftbox SHIPPING estimate (freight, Admin fee, Brokerage); duty, VAT
   and insurance aren't estimated for Ocean yet, and the card says so rather
   than guess a figure.
   ────────────────────────────────────────────────────────────────────────── */

const DECIMAL = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

function decimalOf(raw: string): number | null {
  const s = raw.trim();
  if (!DECIMAL.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export default function OceanCalculator() {
  const [weight, setWeight] = React.useState("");
  const [packagesRaw, setPackagesRaw] = React.useState("1");
  const [consolidated, setConsolidated] = React.useState(true);
  const [touchedWeight, setTouchedWeight] = React.useState(false);

  const w = decimalOf(weight);
  const packages = Math.max(1, Math.round(decimalOf(packagesRaw) ?? 1));
  const ready = w !== null && w > 0;
  const weightError = touchedWeight && weight.trim() !== "" && !ready;

  const quote: OceanQuote | null = ready ? oceanCalculatorQuote(w, packages, consolidated) : null;

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-lg border border-mist/10 bg-ink-2 p-5">
        <p className="inline-flex w-fit rounded-full border border-mist/10 bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-mist">
          {OCEAN_RATE_LINE}
        </p>

        {/* ── Weight ── */}
        <div className="mt-6">
          <label htmlFor="oc-weight" className="mb-2 block text-sm font-semibold text-mist">
            Total weight
          </label>
          <div className="relative">
            <input
              id="oc-weight"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={weight}
              onChange={(e) => setWeight(e.target.value.replace(/[^0-9.]/g, ""))}
              onBlur={() => setTouchedWeight(true)}
              aria-describedby="oc-weight-hint"
              aria-invalid={weightError ? true : undefined}
              className="h-[52px] w-full rounded-md border border-mist/15 bg-ink px-4 pr-12 text-lg font-semibold text-mist focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-400/40"
            />
            <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-dark">
              lb
            </span>
          </div>
          <p id="oc-weight-hint" className="mt-2 text-xs text-muted-dark">
            {weightError ? (
              <span className="font-medium text-red-300">Enter a weight greater than 0 lb.</span>
            ) : (
              "10 lb minimum per shipment — lighter packages are billed as 10 lb."
            )}
          </p>
        </div>

        {/* ── Packages ── */}
        <div className="mt-6">
          <label htmlFor="oc-packages" className="mb-2 block text-sm font-semibold text-mist">
            Number of packages
          </label>
          <div className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={() => setPackagesRaw(String(Math.max(1, packages - 1)))}
              aria-label="Decrease number of packages"
              className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-md border border-mist/15 text-xl font-semibold text-mist transition-colors hover:bg-mist/5"
            >
              −
            </button>
            <input
              id="oc-packages"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={packagesRaw}
              onChange={(e) => setPackagesRaw(e.target.value.replace(/[^0-9]/g, ""))}
              className="h-[48px] w-full rounded-md border border-mist/15 bg-ink px-4 text-center text-lg font-semibold text-mist focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-400/40"
            />
            <button
              type="button"
              onClick={() => setPackagesRaw(String(packages + 1))}
              aria-label="Increase number of packages"
              className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-md border border-mist/15 text-xl font-semibold text-mist transition-colors hover:bg-mist/5"
            >
              +
            </button>
          </div>
          {packages > 1 && (
            <p className="mt-2 text-xs text-muted-dark">
              Split evenly across {packages} packages, unless you weigh each one separately.
            </p>
          )}
        </div>

        {/* ── Consolidated Billing (only meaningful with more than one package) ── */}
        {packages > 1 && (
          <div className="mt-6 flex items-center justify-between gap-3 rounded-md border border-mist/15 bg-ink px-4 py-3">
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-mist">Consolidated Billing</span>
              <span className="mt-0.5 block text-[11px] leading-snug text-muted-dark">
                One delivery, one bill — your packages are priced together.
              </span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={consolidated}
              aria-label="Consolidated Billing"
              onClick={() => setConsolidated((c) => !c)}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                consolidated ? "bg-blue-400" : "bg-mist/20"
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  consolidated ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        )}
      </section>

      {/* ═══ RESULT ═══ */}
      {quote ? (
        <OceanResult quote={quote} />
      ) : (
        <section className="rounded-lg border border-dashed border-mist/15 p-6 text-center">
          <p className="text-sm font-semibold text-mist">Your estimate appears here</p>
          <p className="mx-auto mt-2 max-w-xs text-[13px] leading-relaxed text-muted-dark">
            Enter the total weight to see the Swiftbox shipping cost.
          </p>
        </section>
      )}
    </div>
  );
}

function OceanResult({ quote }: { quote: OceanQuote }) {
  return (
    <section className="overflow-hidden rounded-lg border border-blue-400/25 bg-ink-2">
      <div className="relative px-5 pb-5 pt-6">
        <div className="sb-glow pointer-events-none absolute -right-16 -top-20 h-48 w-48" aria-hidden />
        <p className="relative text-xs font-bold uppercase tracking-widest text-blue-400">
          Swiftbox shipping estimate
        </p>
        <p className="sb-disp relative mt-1.5 text-[40px] leading-none text-mist">
          US${quote.totalUsd.toFixed(2)}
        </p>
        <p className="relative mt-2 text-sm text-muted-dark">
          Freight and fees to Trinidad, in US$ — not your final bill.
        </p>
        {quote.assumedEvenSplit && (
          <p className="relative mt-3 text-[13px] leading-relaxed text-mist/70">
            Assuming the total weight splits evenly across {quote.packages} packages.
          </p>
        )}
        {quote.minApplied && (
          <p className="relative mt-2 rounded-md bg-amber-400/10 px-3.5 py-2.5 text-sm leading-relaxed text-amber-200">
            Ocean has a 10 lb minimum per shipment, so this is billed as {quote.billedLb} lb.
          </p>
        )}
      </div>

      <div className="px-5 pb-2">
        {quote.lines.map((l) => (
          <div key={l.label} className="flex items-start justify-between gap-4 border-t border-mist/10 py-3.5">
            <span className="min-w-0 text-sm font-semibold text-mist">
              {l.label}
              <span className="mt-0.5 block text-[12px] font-normal leading-snug text-muted-dark">{l.basis}</span>
            </span>
            <span className="shrink-0 text-sm font-bold text-mist">US${l.usd.toFixed(2)}</span>
          </div>
        ))}
        <div className="flex items-end justify-between gap-3 border-t-2 border-mist/15 py-4">
          <span className="sb-disp text-sm uppercase tracking-wide text-mist">Total</span>
          <span className="sb-disp text-xl text-blue-400">US${quote.totalUsd.toFixed(2)}</span>
        </div>
      </div>

      <p className="px-5 pb-5 text-[11px] leading-relaxed text-mist/40">
        Estimate only — a guide, not an invoice. Doesn&apos;t include insurance, duty or VAT; free delivery
        in Trinidad and no 7% online purchase tax on Ocean.
      </p>
    </section>
  );
}
