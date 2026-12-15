"use client";

import * as React from "react";
import { APP_STORE_URL } from "@/lib/app-stores";
import { detectInstallEnv } from "@/lib/install-env";
import { inNativeApp, readStorage, writeStorage } from "@/lib/install-client";

/** localStorage key — "1" once the customer has closed the strip. */
export const IOS_APP_STRIP_DISMISS_KEY = "sb_ios_app_strip_dismissed";

/**
 * True for Safari on an iPhone / iPad that is NOT the App Store app. The App
 * Store app is a Capacitor shell loading this same site, and its WKWebView
 * reports a Safari-like user agent, so inNativeApp() (Capacitor's own
 * isNativePlatform) is what rules it out.
 */
export function wantsIosAppStrip(ua: string, maxTouchPoints: number, native: boolean, dismissed: string | null): boolean {
  if (native || dismissed === "1") return false;
  const env = detectInstallEnv(ua, maxTouchPoints);
  return env.os === "ios" && env.iosSafari;
}

/**
 * "Get the iPhone app" — a small dismissible strip with Apple's official
 * "Download on the App Store" badge (served unmodified from /public/badges).
 * Renders nothing on the server and until the client check has run, so the
 * native app and every other browser never see it, not even for a frame.
 */
export default function IosAppStrip({ className = "" }: { className?: string }) {
  const [show, setShow] = React.useState(false);

  React.useEffect(() => {
    setShow(
      wantsIosAppStrip(
        navigator.userAgent,
        navigator.maxTouchPoints ?? 0,
        inNativeApp(),
        readStorage(IOS_APP_STRIP_DISMISS_KEY)
      )
    );
  }, []);

  if (!show) return null;

  function dismiss() {
    writeStorage(IOS_APP_STRIP_DISMISS_KEY, "1");
    setShow(false);
  }

  return (
    <div
      role="region"
      aria-label="Get the iPhone app"
      data-ios-app-strip
      className={`relative mx-auto flex w-full max-w-md items-center gap-3 rounded-xl border border-mist/15 bg-ink-2 py-2 pr-1 pl-4 ${className}`}
    >
      <p className="min-w-0 flex-1 text-sm leading-snug font-semibold text-mist">Get the iPhone app</p>
      <a href={APP_STORE_URL} target="_blank" rel="noopener" className="shrink-0">
        {/* eslint-disable-next-line @next/next/no-img-element -- Apple's badge, served untouched */}
        <img
          src="/badges/app-store-badge.svg"
          alt="Download on the App Store"
          width={120}
          height={40}
          className="block h-10 w-auto"
        />
      </a>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-dark transition-colors hover:text-mist"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-5 w-5" aria-hidden>
          <path strokeLinecap="round" d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );
}
