"use client";

import { useState } from "react";
import { parseDeliveryCode } from "@/lib/delivery-code-core";
import type { MyDeliveryCode } from "@/lib/delivery-code";

type Errors = { tracking?: string; code?: string };

/** The delivery-code form and the customer's own recent codes. */
export default function DeliveryCodeForm({ initial }: { initial: MyDeliveryCode[] }) {
  const [tracking, setTracking] = useState("");
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [rows, setRows] = useState<MyDeliveryCode[]>(initial);

  async function refresh() {
    try {
      const res = await fetch("/api/delivery-code", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { rows?: MyDeliveryCode[] };
      if (Array.isArray(data.rows)) setRows(data.rows);
    } catch {
      /* the list is a convenience; the code is already saved */
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setDone(null);
    setFailed(null);
    const parsed = parseDeliveryCode({ tracking, code });
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await fetch("/api/delivery-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.value),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; errors?: Errors };
      if (res.ok && data.ok) {
        setDone("Got it. Your delivery code has been passed on.");
        setTracking("");
        setCode("");
        void refresh();
      } else if (res.status === 422 && data.errors) {
        setErrors(data.errors);
      } else {
        setFailed(data.error || "We couldn't save your code just now. Please try again, or send it to us on WhatsApp.");
      }
    } catch {
      setFailed("We couldn't save your code just now. Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const input =
    "mt-1.5 w-full rounded-lg border border-mist/10 bg-ink px-3.5 py-3 text-base text-mist outline-none transition-colors placeholder:text-muted-dark focus:border-green";

  return (
    <div className="flex flex-col gap-5">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-lg border border-mist/10 bg-ink-2 p-4">
        <label className="text-sm font-semibold text-mist">
          Tracking number
          <input
            type="text"
            value={tracking}
            onChange={(e) => setTracking(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="e.g. TBA123456789012"
            aria-invalid={!!errors.tracking}
            className={input}
          />
          {errors.tracking && <span className="mt-1 block text-[13px] font-normal text-red-400">{errors.tracking}</span>}
        </label>
        <label className="text-sm font-semibold text-mist">
          Delivery code
          <input
            type="text"
            inputMode="numeric"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="one-time-code"
            placeholder="e.g. 123456"
            aria-invalid={!!errors.code}
            className={`${input} tracking-widest`}
          />
          {errors.code && <span className="mt-1 block text-[13px] font-normal text-red-400">{errors.code}</span>}
        </label>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-green px-4 py-3 text-base font-bold text-ink transition-opacity disabled:opacity-60"
        >
          {busy ? "Sending…" : "Send delivery code"}
        </button>
        {done && <p role="status" className="text-sm font-semibold text-green">{done}</p>}
        {failed && <p role="alert" className="text-sm text-red-400">{failed}</p>}
        <p className="text-[13px] leading-snug text-muted-dark">
          If the store sends you a new code for another delivery attempt, enter the new one here too.
        </p>
      </form>

      {rows.length > 0 && (
        <section className="rounded-lg border border-mist/10 bg-ink-2 p-4">
          <h2 className="text-sm font-bold text-mist">Codes you&apos;ve sent</h2>
          <ul className="mt-2 divide-y divide-mist/10">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
                <span className="font-mono text-base font-bold tracking-widest text-mist">{r.code}</span>
                <span className="min-w-0 break-all font-mono text-xs text-muted-dark">{r.tracking}</span>
                <span className="ml-auto text-xs text-muted-dark">{r.when}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
