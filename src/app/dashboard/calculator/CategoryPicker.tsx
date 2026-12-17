"use client";

import * as React from "react";
import type { EstimateOptions } from "@/lib/estimate-core";

/* ──────────────────────────────────────────────────────────────────────────
   "What are you shipping?" — the same picker/popular-chips/free-text-find
   pattern as Air's CostCalculator.tsx (same EstimateOptions, same
   `/api/estimate?find=` resolver), styled for Ocean's blue accent. A separate
   component because CostCalculator.tsx's own CategoryField isn't exported and
   that file stays byte-for-byte untouched.
   ────────────────────────────────────────────────────────────────────────── */

export default function CategoryPicker({
  options,
  value,
  onChange,
  label = "What are you shipping?",
}: {
  options: EstimateOptions;
  value: string;
  onChange: (name: string) => void;
  label?: string;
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

  const category = options.categories.find((c) => c.name === value) ?? options.categories[0];
  const shownMatches = matches.length > 0 ? matches : options.categories.filter((c) => c.name === resolved);

  return (
    <div>
      <label htmlFor="oc-category" className="mb-2 block text-sm font-semibold text-mist">
        {label}
      </label>
      {!open ? (
        <button
          id="oc-category"
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-md border border-mist/15 bg-ink px-4 py-3 text-left"
        >
          <span className="text-[15px] font-medium text-mist">{value}</span>
          <span className="shrink-0 text-xs font-semibold text-blue-400">Change</span>
        </button>
      ) : (
        <div className="rounded-md border border-blue-400/40 bg-ink">
          <div className="flex items-center gap-2 border-b border-mist/10 px-3">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-muted-dark" aria-hidden>
              <circle cx="11" cy="11" r="8" />
              <path d="M21 21l-4.3-4.3" />
            </svg>
            <input
              id="oc-category"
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
                      c.name === value ? "font-semibold text-blue-400" : "text-mist"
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
                ? "border-blue-400 bg-blue-400 text-ink"
                : "border-mist/15 text-muted-dark hover:border-mist/30 hover:text-mist"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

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
      </div>
      {category.notice && (
        <p className="mt-3 rounded-md bg-amber-400/10 px-3.5 py-2.5 text-sm leading-relaxed text-amber-200">
          {category.notice}
        </p>
      )}
    </div>
  );
}
