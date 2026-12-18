"use client";

import * as React from "react";
import CategoryPicker from "./CategoryPicker";
import { oceanCalculatorQuote, type OceanLandedQuote, type OceanQuote } from "@/lib/ocean-estimate-core";
import { OCEAN_RATE_LINE } from "@/lib/ocean-rate";
import { OCEAN_ADMIN_TIERS, OCEAN_FEES_SHORT, OCEAN_MINIMUM_RULE, oceanMinimumBilledNote } from "@/lib/ocean-copy";
import { decimalOf, type EstimateInput, type EstimateOptions } from "@/lib/estimate-core";

/* ──────────────────────────────────────────────────────────────────────────
   Ocean mode of "Check my cost". The Swiftbox shipping cost (freight, Admin
   fee, Brokerage) is always priced locally, from src/lib/ocean-estimate-core
   (instant — no network), the same as before. Once an item and its value are
   also given, the full landed cost — Insurance, Customs duty and VAT too —
   comes from GET /api/estimate/ocean, which asks the website's air estimate
   for those figures and drops fuel and Online Purchase Tax (ocean-estimate.ts,
   server-only). The Air path (estimate-core.ts, estimate.ts, the /api/estimate
   route, CostCalculator.tsx) is untouched.
   ────────────────────────────────────────────────────────────────────────── */

const DECIMAL = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

function decimalWeight(raw: string): number | null {
  const s = raw.trim();
  if (!DECIMAL.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

type LandedStatus = "idle" | "loading" | "ready" | "unavailable";

export default function OceanCalculator({
  options,
  initial,
}: {
  options: EstimateOptions | null;
  initial: EstimateInput;
}) {
  const [item, setItem] = React.useState(() => initial.item || options?.defaultCategory || "");
  const [value, setValue] = React.useState(() => ((decimalOf(initial.value) ?? 0) >= 1 ? initial.value : ""));
  const [to, setTo] = React.useState<"trinidad" | "tobago">(initial.to);
  const [weight, setWeight] = React.useState("");
  const [packagesRaw, setPackagesRaw] = React.useState("1");
  const [consolidated, setConsolidated] = React.useState(true);
  const [touchedWeight, setTouchedWeight] = React.useState(false);
  const [touchedValue, setTouchedValue] = React.useState(false);

  const w = decimalWeight(weight);
  const packages = Math.max(1, Math.round(decimalWeight(packagesRaw) ?? 1));
  const weightReady = w !== null && w > 0;
  const weightError = touchedWeight && weight.trim() !== "" && !weightReady;

  const dv = decimalOf(value);
  const valueError = touchedValue && value.trim() !== "" && !(dv !== null && dv >= 1);
  const customsReady = options !== null && item.trim() !== "" && dv !== null && dv >= 1;

  const shippingOnly: OceanQuote | null = weightReady ? oceanCalculatorQuote(w, packages, consolidated) : null;

  const [landedStatus, setLandedStatus] = React.useState<LandedStatus>("idle");
  const [landed, setLanded] = React.useState<OceanLandedQuote | null>(null);
  const [customsNote, setCustomsNote] = React.useState<string | null>(null);
  const [nonce, setNonce] = React.useState(0);

  React.useEffect(() => {
    setCustomsNote(null);
    if (!weightReady || !customsReady) {
      setLandedStatus("idle");
      setLanded(null);
      return;
    }
    setLandedStatus("loading");
    const controller = new AbortController();
    const id = window.setTimeout(() => {
      const q = new URLSearchParams();
      q.set("item", item);
      q.set("w", String(w));
      q.set("v", value);
      q.set("to", to);
      q.set("packages", String(packages));
      q.set("consolidated", consolidated ? "1" : "0");
      fetch(`/api/estimate/ocean?${q.toString()}`, { signal: controller.signal })
        .then(async (r) => {
          const body = await r.json().catch(() => null);
          if (r.ok && body?.ok && body.mode === "landed" && body.quote) {
            setLanded(body.quote as OceanLandedQuote);
            setLandedStatus("ready");
          } else if (r.ok && body?.ok && body.mode === "shipping-only") {
            setLanded(null);
            setLandedStatus("unavailable");
            setCustomsNote(
              body.customsUnavailable
                ? "Duty, VAT and insurance couldn't be estimated right now — showing Swiftbox shipping only."
                : null
            );
          } else if (r.status === 400 && body?.error?.message) {
            setLanded(null);
            setLandedStatus("unavailable");
            setCustomsNote(String(body.error.message));
          } else {
            setLanded(null);
            setLandedStatus("unavailable");
          }
        })
        .catch((e) => {
          if ((e as { name?: string })?.name === "AbortError") return;
          setLanded(null);
          setLandedStatus("unavailable");
        });
    }, 350);
    return () => {
      window.clearTimeout(id);
      controller.abort();
    };
  }, [weightReady, customsReady, w, item, value, to, packages, consolidated, nonce]);

  // `landed` is cleared whenever it's stale (inputs changed, or the fetch failed), so its
  // mere presence means "show it" — dimmed with "Updating…" while a new fetch is in flight,
  // exactly like Air's CostCalculator keeps its last-good estimate visible while reloading.
  const showLanded = landed !== null;
  const updatingLanded = landedStatus === "loading";

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-lg border border-mist/10 bg-ink-2 p-5">
        <p className="inline-flex w-fit rounded-full border border-mist/10 bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-mist">
          {OCEAN_RATE_LINE}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted-dark">
          {OCEAN_FEES_SHORT}. {OCEAN_ADMIN_TIERS}
        </p>

        {options ? (
          <div className="mt-6">
            <CategoryPicker options={options} value={item} onChange={setItem} />
          </div>
        ) : (
          <p className="mt-6 rounded-md bg-amber-400/10 px-3.5 py-2.5 text-sm leading-relaxed text-amber-200">
            The item picker isn&apos;t available right now — showing the Swiftbox shipping estimate only.
          </p>
        )}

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
              OCEAN_MINIMUM_RULE
            )}
          </p>
        </div>

        {/* ── What did it cost? ── */}
        {options && (
          <div className="mt-6">
            <label htmlFor="oc-value" className="mb-2 block text-sm font-semibold text-mist">
              What did it cost?
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-dark">
                US$
              </span>
              <input
                id="oc-value"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={value}
                onChange={(e) => setValue(e.target.value.replace(/[^0-9.]/g, ""))}
                onBlur={() => setTouchedValue(true)}
                aria-describedby="oc-value-hint"
                aria-invalid={valueError ? true : undefined}
                className="h-[52px] w-full rounded-md border border-mist/15 bg-ink pl-[3.25rem] pr-4 text-lg font-semibold text-mist focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-400/40"
              />
            </div>
            <p id="oc-value-hint" className="mt-2 text-xs text-muted-dark">
              {valueError ? (
                <span className="font-medium text-red-300">Declared value must be at least US$1.</span>
              ) : (
                "Add this to see duty, VAT and insurance too — total value of everything in this shipment."
              )}
            </p>
          </div>
        )}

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

        {/* ── Destination ── */}
        {options && (
          <fieldset className="mt-6">
            <legend className="mb-2 text-sm font-semibold text-mist">Deliver to</legend>
            <div className="flex gap-1.5 rounded-lg bg-ink p-1.5">
              {options.delivery.map((opt) => (
                <label key={opt.value} className="relative flex-1">
                  <input
                    type="radio"
                    name="oc-zone"
                    className="peer sr-only"
                    checked={to === opt.value}
                    onChange={() => setTo(opt.value)}
                  />
                  <span className="flex min-h-[48px] cursor-pointer flex-col items-center justify-center rounded-md px-2 text-center text-sm font-medium text-muted-dark transition-colors peer-checked:bg-ink-2 peer-checked:text-mist peer-checked:ring-1 peer-checked:ring-blue-400/40 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400">
                    {opt.label}
                    <span className="text-[11px] font-normal text-muted-dark">{opt.note}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </section>

      {/* ═══ RESULT ═══ */}
      {showLanded && landed ? (
        <OceanLandedResult quote={landed} updating={updatingLanded} />
      ) : shippingOnly ? (
        <OceanShippingOnlyResult
          quote={shippingOnly}
          updating={updatingLanded}
          note={customsNote}
          onRetry={landedStatus === "unavailable" && customsReady ? () => setNonce((n) => n + 1) : null}
        />
      ) : (
        <section className="rounded-lg border border-dashed border-mist/15 p-6 text-center">
          <p className="text-sm font-semibold text-mist">Your estimate appears here</p>
          <p className="mx-auto mt-2 max-w-xs text-[13px] leading-relaxed text-muted-dark">
            Enter the total weight to see the Swiftbox shipping cost — add what you&apos;re shipping and its
            value for the full cost to your door.
          </p>
        </section>
      )}
    </div>
  );
}

/* ── Shipping-only result (no item/value yet, or the website couldn't be reached) ── */

function OceanShippingOnlyResult({
  quote,
  updating,
  note,
  onRetry,
}: {
  quote: OceanQuote;
  updating: boolean;
  note: string | null;
  onRetry: (() => void) | null;
}) {
  return (
    <section
      className={`overflow-hidden rounded-lg border border-blue-400/25 bg-ink-2 transition-opacity duration-200 ${
        updating ? "opacity-60" : "opacity-100"
      }`}
    >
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
        {updating && <p className="relative mt-2 text-[12px] font-medium text-blue-400">Updating…</p>}
        {note && (
          <p className="relative mt-3 rounded-md bg-amber-400/10 px-3.5 py-2.5 text-sm leading-relaxed text-amber-200">
            {note}
            {onRetry && (
              <button type="button" onClick={onRetry} className="ml-2 font-bold underline underline-offset-2">
                Try again
              </button>
            )}
          </p>
        )}
        {quote.assumedEvenSplit && (
          <p className="relative mt-3 text-[13px] leading-relaxed text-mist/70">
            Assuming the total weight splits evenly across {quote.packages} packages.
          </p>
        )}
        {quote.minApplied && (
          <p className="relative mt-2 rounded-md bg-amber-400/10 px-3.5 py-2.5 text-sm leading-relaxed text-amber-200">
            {oceanMinimumBilledNote(quote.billedLb)}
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
        Estimate only — a guide, not an invoice. Doesn&apos;t include insurance, duty or VAT; no 7% online
        purchase tax on Ocean.
      </p>
    </section>
  );
}

/* ── Full landed result (item + value given, duty/VAT/insurance included) ── */

function OceanLandedResult({ quote, updating }: { quote: OceanLandedQuote; updating: boolean }) {
  return (
    <section
      className={`overflow-hidden rounded-lg border border-blue-400/25 bg-ink-2 transition-opacity duration-200 ${
        updating ? "opacity-60" : "opacity-100"
      }`}
    >
      <div className="relative px-5 pb-5 pt-6">
        <div className="sb-glow pointer-events-none absolute -right-16 -top-20 h-48 w-48" aria-hidden />
        <p className="relative text-xs font-bold uppercase tracking-widest text-blue-400">
          Estimated cost to your door, by sea
        </p>
        <p className="sb-disp relative mt-1.5 text-[40px] leading-none text-mist">
          TT${quote.totalTtd.toFixed(2)}
        </p>
        <p className="relative mt-2 text-sm text-muted-dark">
          US${quote.totalUsd.toFixed(2)}
          {quote.tobago && <span className="text-mist/40"> + TT${quote.tobago.ttd.toFixed(2)} {quote.tobago.label}</span>}
        </p>
        {updating && <p className="relative mt-2 text-[12px] font-medium text-blue-400">Updating…</p>}
        {quote.assumedEvenSplit && (
          <p className="relative mt-3 text-[13px] leading-relaxed text-mist/70">
            Assuming the total weight splits evenly across {quote.packages} packages.
          </p>
        )}
        {quote.minApplied && (
          <p className="relative mt-2 rounded-md bg-amber-400/10 px-3.5 py-2.5 text-sm leading-relaxed text-amber-200">
            {oceanMinimumBilledNote(quote.billedLb)}
          </p>
        )}
      </div>

      <div className="px-5">
        {quote.groups.map((g) => (
          <OceanGroup key={g.key} group={g} roe={quote.roe} />
        ))}
        {quote.tobago && (
          <div className="flex items-center justify-between gap-3 border-t border-mist/10 py-3.5">
            <span className="text-sm font-semibold text-mist">{quote.tobago.label}</span>
            <span className="text-sm font-bold text-mist">TT${quote.tobago.ttd.toFixed(2)}</span>
          </div>
        )}
        <div className="flex items-end justify-between gap-3 border-t-2 border-mist/15 py-4">
          <span className="sb-disp text-sm uppercase tracking-wide text-mist">Total</span>
          <span className="text-right">
            <span className="sb-disp block text-xl text-blue-400">TT${quote.totalTtd.toFixed(2)}</span>
            <span className="block text-[11px] text-mist/40">US${quote.totalUsd.toFixed(2)}</span>
          </span>
        </div>
      </div>

      <p className="px-5 pb-5 text-[11px] leading-relaxed text-mist/40">
        Estimate only — a guide, not an invoice. TT$ at the Swiftbox rate of {quote.roe.toFixed(2)} per US$1; the
        rate at invoicing may differ. No fuel surcharge and no 7% online purchase tax on Ocean.
      </p>
    </section>
  );
}

function OceanGroup({ group, roe }: { group: OceanLandedQuote["groups"][number]; roe: number }) {
  const [open, setOpen] = React.useState(false);
  const blue = group.key === "swiftbox";
  const id = `oc-group-${group.key}`;
  return (
    <div className="border-t border-mist/10 py-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={id}
        className="flex min-h-[52px] w-full items-center justify-between gap-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
      >
        <span className="flex items-center gap-2.5">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${blue ? "bg-blue-400" : "bg-amber-300"}`} aria-hidden />
          <span className="text-sm font-semibold text-mist">{group.title}</span>
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            className={`text-mist/40 transition-transform ${open ? "rotate-180" : ""}`}
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </span>
        <span className="shrink-0 text-right">
          <span className={`block text-sm font-bold ${blue ? "text-blue-400" : "text-amber-300"}`}>
            TT${(group.subtotalUsd * roe).toFixed(2)}
          </span>
          <span className="block text-[11px] text-mist/40">US${group.subtotalUsd.toFixed(2)}</span>
        </span>
      </button>
      <div id={id} hidden={!open} className="pb-2 pl-5">
        {group.lines.map((l) => (
          <div key={l.label} className="flex items-start justify-between gap-4 py-2.5">
            <span className="text-[13px] leading-snug text-muted-dark">
              {l.label}
              {l.note && <span className="mt-0.5 block text-[11px] text-mist/35">{l.note}</span>}
            </span>
            <span className="shrink-0 text-right">
              <span className="block text-sm font-semibold text-mist">TT${(l.usd * roe).toFixed(2)}</span>
              <span className="block text-[11px] text-mist/40">US${l.usd.toFixed(2)}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
