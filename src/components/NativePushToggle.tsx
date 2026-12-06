"use client";

import * as React from "react";
import { disableNativePush, enableNativePush, isNativeIos, readNativePushState } from "@/lib/native-push";
import {
  PUSH_DENIED_TEXT,
  PUSH_FAILED_TEXT,
  PUSH_TOGGLE_LABEL,
  PUSH_TOGGLE_OFF_TEXT,
  PUSH_TOGGLE_ON_TEXT,
} from "@/lib/ios-push-core";

/**
 * Account page switch "Notifications on this iPhone" — ONLY in the iPhone app and
 * only once the server side is ready (admin migration 123). ON asks iOS (the first
 * time) and stores this phone's token; OFF deletes it on the server.
 */
export default function NativePushToggle() {
  const [ready, setReady] = React.useState(false);
  const [on, setOn] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isNativeIos()) return;
    let cancelled = false;
    void readNativePushState().then((s) => {
      if (cancelled || !s.available) return;
      setOn(s.enabled);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!ready) return null;

  async function toggle() {
    setBusy(true);
    setMessage(null);
    if (on) {
      const ok = await disableNativePush();
      if (ok) setOn(false);
      else setMessage(PUSH_FAILED_TEXT);
    } else {
      const r = await enableNativePush();
      if (r === "enabled") setOn(true);
      else setMessage(r === "denied" ? PUSH_DENIED_TEXT : PUSH_FAILED_TEXT);
    }
    setBusy(false);
  }

  return (
    <section className="rounded-lg border border-mist/10 bg-ink-2 p-5" data-native-push-toggle>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-dark">{PUSH_TOGGLE_LABEL}</p>
          <p className="mt-1 text-sm text-mist">{on ? PUSH_TOGGLE_ON_TEXT : PUSH_TOGGLE_OFF_TEXT}</p>
          {message && (
            <p role="status" className="mt-2 text-sm text-amber-300">
              {message}
            </p>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={PUSH_TOGGLE_LABEL}
          onClick={toggle}
          disabled={busy}
          className={`relative mt-1 inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
            on ? "bg-green" : "bg-mist/20"
          }`}
        >
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-6" : "translate-x-1"}`} />
        </button>
      </div>
    </section>
  );
}
