"use client";

import * as React from "react";
import {
  dismissPushCard,
  enableNativePush,
  isNativeIos,
  pushCardDismissed,
  readNativePushState,
} from "@/lib/native-push";
import {
  PUSH_CARD_TEXT,
  PUSH_CARD_TITLE,
  PUSH_DENIED_TEXT,
  PUSH_ENABLE,
  PUSH_FAILED_TEXT,
  PUSH_NOT_NOW,
} from "@/lib/ios-push-core";

/**
 * Dashboard "Get delivery updates" card — ONLY in the iPhone app, ONLY signed in
 * (the dashboard), ONLY while this phone is not yet turned on and the customer has
 * not tapped Not now. Nothing is asked of iOS until Enable is tapped. Browsers and
 * the Android app never see it (they keep the web as it is).
 */
export default function NativePushCard() {
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isNativeIos() || pushCardDismissed()) return;
    let cancelled = false;
    void readNativePushState().then((s) => {
      if (!cancelled && s.available && !s.enabled) setShow(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!show) return null;

  async function enable() {
    setBusy(true);
    setMessage(null);
    const r = await enableNativePush();
    setBusy(false);
    if (r === "enabled") {
      setShow(false);
    } else if (r === "denied") {
      setMessage(PUSH_DENIED_TEXT);
    } else {
      setMessage(PUSH_FAILED_TEXT);
    }
  }

  function notNow() {
    dismissPushCard();
    setShow(false);
  }

  return (
    <section className="relative overflow-hidden rounded-lg border border-green/40 bg-ink-2 p-5" data-native-push-card>
      <div className="sb-glow absolute -top-16 -right-16 h-40 w-40" aria-hidden />
      <p className="relative text-xs font-semibold uppercase tracking-widest text-green">{PUSH_CARD_TITLE}</p>
      <p className="relative mt-2 text-sm leading-relaxed text-mist">{PUSH_CARD_TEXT}</p>
      {message && (
        <p role="status" className="relative mt-3 text-sm text-amber-300">
          {message}
        </p>
      )}
      <div className="relative mt-4 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={enable}
          disabled={busy}
          className="rounded-lg bg-green px-4 py-3 text-sm font-bold text-ink transition-colors hover:bg-green-deep disabled:opacity-50"
        >
          {PUSH_ENABLE}
        </button>
        <button
          type="button"
          onClick={notNow}
          disabled={busy}
          className="rounded-lg border border-mist/20 px-4 py-3 text-sm font-semibold text-mist disabled:opacity-50"
        >
          {PUSH_NOT_NOW}
        </button>
      </div>
    </section>
  );
}
