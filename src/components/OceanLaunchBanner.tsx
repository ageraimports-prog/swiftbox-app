"use client";

import * as React from "react";
import Link from "next/link";
import { readStorage, writeStorage } from "@/lib/install-client";
import { OCEAN_BANNER_BODY, OCEAN_BANNER_DISMISS_KEY, OCEAN_BANNER_TITLE, wantsOceanBanner } from "@/lib/ocean-banner-core";

/**
 * "New: Swiftbox Ocean" — a dismissible launch banner on the Dashboard. The
 * dismissal rule and copy are pure (`ocean-banner-core.ts`, tested there); this
 * file is only the DOM: read/write localStorage (the `IosAppStrip`/
 * `InstallReminder` pattern — no admin/owner broadcast or notice table exists
 * for the app to read instead) and render.
 */
export default function OceanLaunchBanner() {
  const [show, setShow] = React.useState(false);

  React.useEffect(() => {
    setShow(wantsOceanBanner(readStorage(OCEAN_BANNER_DISMISS_KEY)));
  }, []);

  if (!show) return null;

  function dismiss() {
    writeStorage(OCEAN_BANNER_DISMISS_KEY, "1");
    setShow(false);
  }

  return (
    <div
      role="region"
      aria-label="New: Swiftbox Ocean"
      className="relative overflow-hidden rounded-lg border border-blue-400/25 bg-ink-2 p-5"
    >
      <div className="sb-glow pointer-events-none absolute -right-16 -top-20 h-48 w-48" aria-hidden />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="rounded-sm bg-blue-400/10 px-2 py-0.5 text-xs font-bold text-blue-400">NEW</span>
          <p className="sb-disp mt-2 text-lg text-mist">{OCEAN_BANNER_TITLE}</p>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-dark">{OCEAN_BANNER_BODY}</p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-dark transition-colors hover:text-mist"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-5 w-5" aria-hidden>
            <path strokeLinecap="round" d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>

      <div className="relative mt-4 flex flex-wrap gap-2">
        <Link
          href="/dashboard/account"
          className="flex min-h-[40px] items-center justify-center rounded-md border border-blue-400/40 px-4 text-sm font-bold text-blue-400 transition-colors hover:bg-blue-400/10"
        >
          View Ocean address
        </Link>
        <Link
          href="/dashboard/calculator?mode=ocean"
          className="flex min-h-[40px] items-center justify-center rounded-md px-4 text-sm font-bold text-mist transition-colors hover:text-blue-400"
        >
          Try the calculator
        </Link>
      </div>
    </div>
  );
}
