"use client";

import * as React from "react";
import {
  UNAVAILABLE_TEXT,
  decimalOf,
  estimateQuery,
  inputReady,
  weightHintFor,
  type Estimate,
  type EstimateGroup,
  type EstimateInput,
  type EstimateOptions,
} from "@/lib/estimate-core";

/* ──────────────────────────────────────────────────────────────────────────
   "Check my cost". The form mirrors swiftboxtt.com/calculator (item, weight
   with 1 / 2 / 5 / 10 lb presets, what it cost in US$, Trinidad or Tobago);
   every figure comes back from the website through this app's /api/estimate.
   No arithmetic and no rate lives here.

   The total and the Swiftbox / government split are always shown; the two
   breakdown groups start collapsed. If the website can't be reached the result
   is replaced by a plain "unavailable" message — never an old or guessed figure.
   ────────────────────────────────────────────────────────────────────────── */

type Status = "idle" | "loading" | "ready" | "unavailable";

export default function CostCalculator({
  options,
  initial,
}: {
  options: EstimateOptions;
  initial: EstimateInput;
}) {
  const names = React.useMemo(() => options.categories.map((c) => c.name), [options.categories]);
  const exactName = React.useCallback(
    (raw: string) => names.find((n) => n.toLowerCase() === raw.trim().toLowerCase()) ?? null,
    [names]
  );

  const [item, setItem] = React.useState(() => exactName(initial.item) ?? options.defaultCategory);
  const [weight, setWeight] = React.useState(() => (decimalOf(initial.weight) ?? 0) > 0 ? initial.weight : "");
  const [value, setValue] = React.useState(() => (decimalOf(initial.value) ?? 0) >= 1 ? initial.value : "");
  const [to, setTo] = React.useState<"trinidad" | "tobago">(initial.to);
  const [touchedWeight, setTouchedWeight] = React.useState(false);
  const [touchedValue, setTouchedValue] = React.useState(false);

  /* A ?item= that isn't an exact name goes through the website's own resolver once. */
  React.useEffect(() => {
    const raw = initial.item.trim();
    if (!raw || exactName(raw)) return;
    let cancelled = false;
    fetch(`/api/estimate?find=${encodeURIComponent(raw)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && typeof d.match === "string" && names.includes(d.match)) setItem(d.match);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initial.item, exactName, names]);

  const category = options.categories.find((c) => c.name === item) ?? options.categories[0];
  const input: EstimateInput = { item, weight, value, to };
  const ready = inputReady(input);
  const query = ready ? estimateQuery(input) : "";

  const [status, setStatus] = React.useState<Status>("idle");
  const [estimate, setEstimate] = React.useState<Estimate | null>(null);
  const [serverError, setServerError] = React.useState<{ field: string; message: string } | null>(null);
  const [nonce, setNonce] = React.useState(0);

  React.useEffect(() => {
    setServerError(null);
    if (!query) {
      setStatus("idle");
      setEstimate(null);
      return;
    }
    setStatus("loading");
    const controller = new AbortController();
    const id = window.setTimeout(() => {
      fetch(`/api/estimate?${query}`, { signal: controller.signal })
        .then(async (r) => {
          const body = await r.json().catch(() => null);
          if (r.ok && body?.ok && body.estimate) {
            setEstimate(body.estimate as Estimate);
            setStatus("ready");
          } else if (r.status === 400 && body?.error?.message) {
            setEstimate(null);
            setServerError({ field: String(body.error.field), message: String(body.error.message) });
            setStatus("idle");
          } else {
            setEstimate(null);
            setStatus("unavailable");
          }
        })
        .catch((e) => {
          if ((e as { name?: string })?.name === "AbortError") return;
          setEstimate(null);
          setStatus("unavailable");
        });
    }, 350);
    return () => {
      window.clearTimeout(id);
      controller.abort();
    };
  }, [query, nonce]);

  /* Keep the address bar in step, so Back and a reload keep the quote. */
  React.useEffect(() => {
    const id = window.setTimeout(() => {
      const q = new URLSearchParams();
      q.set("item", item);
      const w = decimalOf(weight);
      const v = decimalOf(value);
      if (w !== null && w > 0) q.set("w", String(w));
      if (v !== null && v >= 1) q.set("v", String(v));
      if (to === "tobago") q.set("to", "tobago");
      window.history.replaceState(window.history.state, "", `${window.location.pathname}?${q.toString()}`);
    }, 500);
    return () => window.clearTimeout(id);
  }, [item, weight, value, to]);

  const wt = decimalOf(weight);
  const dv = decimalOf(value);
  const weightError =
    serverError?.field === "weight"
      ? serverError.message
      : touchedWeight && weight.trim() !== "" && !(wt !== null && wt > 0)
        ? options.weightError
        : "";
  const valueError =
    serverError?.field === "value"
      ? serverError.message
      : touchedValue && value.trim() !== "" && !(dv !== null && dv >= 1)
        ? options.valueError
        : "";

  const stepWeight = (delta: number) => {
    const current = wt ?? 0;
    const next = Math.max(0, Math.round((current + delta) * 2) / 2);
    setTouchedWeight(true);
    setWeight(next === 0 ? "" : String(next));
  };

  const shownEstimate = status === "ready" || status === "loading" ? estimate : null;
  const chargeable = shownEstimate && wt !== null && shownEstimate.weight === wt ? shownEstimate.chargeableWeight : null;

  return (
    <div className="flex flex-col gap-5">
      {/* ═══ FORM ═══ */}
      <section className="rounded-lg border border-mist/10 bg-ink-2 p-5">
        <CategoryField options={options} value={item} onChange={setItem} />

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              category.dutyLabel === "Duty free" ? "bg-green/20 text-green" : "bg-mist/10 text-muted-dark"
            }`}
          >
            {category.dutyLabel}
          </span>
          {category.vatExempt && (
            <span className="rounded-full bg-green/20 px-2.5 py-1 text-xs font-semibold text-green">VAT exempt</span>
          )}
          {category.optExempt && (
            <span className="rounded-full bg-green/20 px-2.5 py-1 text-xs font-semibold text-green">
              No online purchase tax
            </span>
          )}
        </div>
        {serverError?.field === "item" && (
          <p className="mt-2 text-xs font-medium text-red-300">{serverError.message}</p>
        )}
        {category.notice && (
          <p className="mt-3 rounded-md bg-amber-400/10 px-3.5 py-2.5 text-sm leading-relaxed text-amber-200">
            {category.notice}
          </p>
        )}

        {/* ── Weight ── */}
        <div className="mt-6">
          <label htmlFor="mc-weight" className="mb-2 block text-sm font-semibold text-mist">
            How much does it weigh?
          </label>
          <div className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={() => stepWeight(-1)}
              aria-label="Decrease weight by 1 pound"
              className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-md border border-mist/15 text-xl font-semibold text-mist transition-colors hover:bg-mist/5"
            >
              −
            </button>
            <div className="relative flex-1">
              <input
                id="mc-weight"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={weight}
                onChange={(e) => setWeight(e.target.value.replace(/[^0-9.]/g, ""))}
                onBlur={() => setTouchedWeight(true)}
                aria-describedby="mc-weight-hint"
                aria-invalid={weightError ? true : undefined}
                className="h-[52px] w-full rounded-md border border-mist/15 bg-ink px-4 pr-12 text-center text-lg font-semibold text-mist focus:border-green focus:outline-none focus:ring-2 focus:ring-green/40"
              />
              <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-dark">
                lb
              </span>
            </div>
            <button
              type="button"
              onClick={() => stepWeight(1)}
              aria-label="Increase weight by 1 pound"
              className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-md border border-mist/15 text-xl font-semibold text-mist transition-colors hover:bg-mist/5"
            >
              +
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {options.weightPresets.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => {
                  setWeight(String(w));
                  setTouchedWeight(true);
                }}
                aria-pressed={wt === w}
                className={`min-h-[44px] rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                  wt === w
                    ? "border-green bg-green text-ink"
                    : "border-mist/15 text-muted-dark hover:border-mist/30 hover:text-mist"
                }`}
              >
                {w} lb
              </button>
            ))}
          </div>
          <p id="mc-weight-hint" className="mt-2 text-xs text-muted-dark">
            {weightError ? (
              <span className="font-medium text-red-300">{weightError}</span>
            ) : (
              weightHintFor(wt, chargeable, options.weightHint)
            )}
          </p>
        </div>

        {/* ── What it cost ── */}
        <div className="mt-6">
          <label htmlFor="mc-value" className="mb-2 block text-sm font-semibold text-mist">
            What did it cost?
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-dark">
              US$
            </span>
            <input
              id="mc-value"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/[^0-9.]/g, ""))}
              onBlur={() => setTouchedValue(true)}
              aria-describedby="mc-value-hint"
              aria-invalid={valueError ? true : undefined}
              className="h-[52px] w-full rounded-md border border-mist/15 bg-ink pl-[3.25rem] pr-4 text-lg font-semibold text-mist focus:border-green focus:outline-none focus:ring-2 focus:ring-green/40"
            />
          </div>
          <p id="mc-value-hint" className="mt-2 text-xs text-muted-dark">
            {valueError ? <span className="font-medium text-red-300">{valueError}</span> : options.valueHint}
          </p>
        </div>

        {/* ── Destination ── */}
        <fieldset className="mt-6">
          <legend className="mb-2 text-sm font-semibold text-mist">Deliver to</legend>
          <div className="flex gap-1.5 rounded-lg bg-ink p-1.5">
            {options.delivery.map((opt) => (
              <label key={opt.value} className="relative flex-1">
                <input
                  type="radio"
                  name="mc-zone"
                  className="peer sr-only"
                  checked={to === opt.value}
                  onChange={() => setTo(opt.value)}
                />
                <span className="flex min-h-[48px] cursor-pointer flex-col items-center justify-center rounded-md px-2 text-center text-sm font-medium text-muted-dark transition-colors peer-checked:bg-ink-2 peer-checked:text-mist peer-checked:ring-1 peer-checked:ring-green/40 peer-focus-visible:ring-2 peer-focus-visible:ring-green">
                  {opt.label}
                  <span className="text-[11px] font-normal text-muted-dark">{opt.note}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      {/* ═══ RESULT ═══ */}
      <div aria-live="polite" aria-busy={status === "loading"}>
        {status === "unavailable" ? (
          <section role="alert" className="rounded-lg border border-mist/10 bg-ink-2 p-5 text-center">
            <p className="text-sm font-semibold text-mist">{UNAVAILABLE_TEXT}</p>
            <button
              type="button"
              onClick={() => setNonce((n) => n + 1)}
              className="mt-4 inline-flex min-h-[44px] items-center rounded-lg bg-green px-5 text-sm font-bold text-ink transition-colors hover:bg-green-deep"
            >
              Try again
            </button>
          </section>
        ) : shownEstimate ? (
          <EstimateCard estimate={shownEstimate} updating={status === "loading"} />
        ) : status === "loading" ? (
          <section className="animate-pulse rounded-lg border border-mist/10 bg-ink-2 p-5">
            <div className="h-3 w-40 rounded bg-mist/10" />
            <div className="mt-3 h-9 w-48 rounded bg-mist/10" />
            <div className="mt-3 h-3 w-24 rounded bg-mist/10" />
            <div className="mt-6 h-2.5 w-full rounded-full bg-mist/10" />
          </section>
        ) : (
          <section className="rounded-lg border border-dashed border-mist/15 p-6 text-center">
            <p className="text-sm font-semibold text-mist">Your estimate appears here</p>
            <p className="mx-auto mt-2 max-w-xs text-[13px] leading-relaxed text-muted-dark">
              Pick what you&apos;re shipping, then type its weight and what it cost — you&apos;ll see
              the full cost to your door in TT$.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}

/* ── The result card ──────────────────────────────────────────────────── */

function EstimateCard({ estimate, updating }: { estimate: Estimate; updating: boolean }) {
  const { split } = estimate;
  return (
    <section
      className={`overflow-hidden rounded-lg border border-green/25 bg-ink-2 transition-opacity duration-200 ${
        updating ? "opacity-60" : "opacity-100"
      }`}
    >
      <div className="relative px-5 pb-5 pt-6">
        <div className="sb-glow pointer-events-none absolute -right-16 -top-20 h-48 w-48" aria-hidden />
        <p className="relative text-xs font-bold uppercase tracking-widest text-green">
          Estimated cost to your door
        </p>
        <p className="sb-disp relative mt-1.5 text-[40px] leading-none text-mist" data-testid="estimate-total-ttd">
          {estimate.total.ttd}
        </p>
        <p className="relative mt-2 text-sm text-muted-dark" data-testid="estimate-total-usd">
          {estimate.total.usd}
          {estimate.tobago && (
            <span className="text-mist/40"> + {estimate.tobago.ttd} {estimate.tobago.label}</span>
          )}
        </p>
        <p className="relative mt-3 text-[13px] leading-relaxed text-mist/70">{estimate.summary}</p>
        {updating && <p className="relative mt-2 text-[12px] font-medium text-green">Updating…</p>}

        <div className="relative mt-5">
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-mist/10" aria-hidden>
            <div className="h-full bg-green transition-all duration-500" style={{ width: `${split.swiftboxPct}%` }} />
            <div className="h-full bg-blue-400 transition-all duration-500" style={{ width: `${split.govPct}%` }} />
          </div>
          <p className="mt-2 text-[12px] text-muted-dark">
            <span className="font-semibold text-green">{split.swiftboxPct}% Swiftbox</span>
            <span className="px-1.5 text-mist/30">·</span>
            <span className="font-semibold text-blue-400">{split.govPct}% government tax</span>
            <span className="block text-[11px] text-mist/40">{split.note}</span>
          </p>
        </div>
      </div>

      <div className="px-5">
        {estimate.groups.map((g) => (
          <Group key={g.key} group={g} />
        ))}
        {estimate.tobago && (
          <div className="flex items-center justify-between gap-3 border-t border-mist/10 py-3.5">
            <span className="text-sm font-semibold text-mist">{estimate.tobago.label}</span>
            <span className="text-sm font-bold text-mist">{estimate.tobago.ttd}</span>
          </div>
        )}
        <div className="flex items-end justify-between gap-3 border-t-2 border-mist/15 py-4">
          <span className="sb-disp text-sm uppercase tracking-wide text-mist">Total</span>
          <span className="text-right">
            <span className="sb-disp block text-xl text-green">{estimate.total.ttd}</span>
            <span className="block text-[11px] text-mist/40">
              {estimate.total.usd}
              {estimate.tobago ? ` + ${estimate.tobago.ttd}` : ""}
            </span>
          </span>
        </div>
      </div>

      <p className="px-5 pb-5 text-[11px] leading-relaxed text-mist/40">{estimate.disclaimer}</p>
    </section>
  );
}

function Group({ group }: { group: EstimateGroup }) {
  const [open, setOpen] = React.useState(false);
  const green = group.key === "swiftbox";
  const id = `mc-group-${group.key}`;
  return (
    <div className="border-t border-mist/10 py-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={id}
        className="flex min-h-[52px] w-full items-center justify-between gap-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
      >
        <span className="flex items-center gap-2.5">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${green ? "bg-green" : "bg-blue-400"}`} aria-hidden />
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
          <span className={`block text-sm font-bold ${green ? "text-green" : "text-blue-400"}`}>{group.subtotal.ttd}</span>
          <span className="block text-[11px] text-mist/40">{group.subtotal.usd}</span>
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
              <span className="block text-sm font-semibold text-mist">{l.ttd}</span>
              <span className="block text-[11px] text-mist/40">{l.usd}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── What are you shipping? ───────────────────────────────────────────── */

function CategoryField({
  options,
  value,
  onChange,
}: {
  options: EstimateOptions;
  value: string;
  onChange: (name: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [resolved, setResolved] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const matches = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = options.categories;
    if (!q) return all;
    const starts = all.filter((c) => c.name.toLowerCase().startsWith(q));
    const contains = all.filter((c) => !starts.includes(c) && c.name.toLowerCase().includes(q));
    return [...starts, ...contains];
  }, [query, options.categories]);

  /* Nothing on name — ask the website's resolver ("sneakers" → shoes), as its picker does. */
  React.useEffect(() => {
    setResolved(null);
    const q = query.trim();
    if (!open || q.length < 3 || matches.length > 0) return;
    const controller = new AbortController();
    const id = window.setTimeout(() => {
      fetch(`/api/estimate?find=${encodeURIComponent(q)}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && typeof d.match === "string" && setResolved(d.match))
        .catch(() => {});
    }, 300);
    return () => {
      window.clearTimeout(id);
      controller.abort();
    };
  }, [query, open, matches.length]);

  const pick = (name: string) => {
    onChange(name);
    setQuery("");
    setOpen(false);
  };

  const shownMatches = matches.length > 0 ? matches : options.categories.filter((c) => c.name === resolved);

  return (
    <div>
      <label htmlFor="mc-category" className="mb-2 block text-sm font-semibold text-mist">
        What are you shipping?
      </label>
      {!open ? (
        <button
          id="mc-category"
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-md border border-mist/15 bg-ink px-4 py-3 text-left"
        >
          <span className="text-[15px] font-medium text-mist">{value}</span>
          <span className="shrink-0 text-xs font-semibold text-green">Change</span>
        </button>
      ) : (
        <div className="rounded-md border border-green/40 bg-ink">
          <div className="flex items-center gap-2 border-b border-mist/10 px-3">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-muted-dark" aria-hidden>
              <circle cx="11" cy="11" r="8" />
              <path d="M21 21l-4.3-4.3" />
            </svg>
            <input
              id="mc-category"
              ref={inputRef}
              type="text"
              autoComplete="off"
              spellCheck={false}
              placeholder="Search — clothing, laptop, car parts…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setOpen(false);
                if (e.key === "Enter" && shownMatches[0]) {
                  e.preventDefault();
                  pick(shownMatches[0].name);
                }
              }}
              className="min-h-[48px] flex-1 bg-transparent text-[15px] text-mist placeholder:text-muted-dark focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="min-h-[44px] px-2 text-xs font-semibold text-muted-dark hover:text-mist"
            >
              Cancel
            </button>
          </div>
          <ul role="listbox" aria-label="Items" className="max-h-72 overflow-y-auto py-1">
            {shownMatches.length === 0 ? (
              <li className="px-4 py-3 text-sm text-muted-dark">
                No match — try another word, or pick the closest item.
              </li>
            ) : (
              shownMatches.map((c) => (
                <li key={c.name} role="option" aria-selected={c.name === value}>
                  <button
                    type="button"
                    onClick={() => pick(c.name)}
                    className={`flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm hover:bg-mist/5 ${
                      c.name === value ? "font-semibold text-green" : "text-mist"
                    }`}
                  >
                    <span>{c.name}</span>
                    <span className="shrink-0 text-xs text-muted-dark">{c.dutyLabel}</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2" aria-label="Popular items">
        {options.popular.map((p) => (
          <button
            key={p.name}
            type="button"
            onClick={() => pick(p.name)}
            aria-pressed={value === p.name}
            className={`min-h-[36px] rounded-full border px-3 py-1 text-[13px] font-medium transition-colors ${
              value === p.name
                ? "border-green bg-green text-ink"
                : "border-mist/15 text-muted-dark hover:border-mist/30 hover:text-mist"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}
