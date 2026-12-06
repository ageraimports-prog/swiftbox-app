"use client";

/**
 * Native iPhone push, browser half. Runs ONLY inside the Swiftbox App Store app
 * (SwiftboxIOS), where Capacitor injects its bridge into this site. In a browser,
 * the installed PWA and the Android app `isNativeIos()` is false and nothing here
 * does anything — the Capacitor modules are loaded lazily, only after that check,
 * so a page where Capacitor is absent can never crash on them.
 *
 * Permission is asked ONLY from `enableNativePush()`, i.e. when the customer taps
 * Enable (dashboard card or Account toggle) while signed in. `refreshNativePush()`
 * re-sends the token on app start without asking, and the server accepts that only
 * for a phone this same customer turned on (cookie sb_apns, see ios-push-core.ts).
 */
import { safePushTarget } from "./ios-push-core";

type PushModule = typeof import("@capacitor/push-notifications");

/** "dismissed" = the customer tapped Not now on the dashboard card. */
const CARD_KEY = "sb_push_card";

let pushModule: Promise<PushModule> | null = null;
let listenersReady: Promise<void> | null = null;
let pendingRegistration: {
  resolve: (token: string) => void;
  reject: (e: Error) => void;
} | null = null;
let registrationMode: "enable" | "refresh" = "refresh";

export function isNativeIos(): boolean {
  if (typeof window === "undefined") return false;
  // Capacitor's injected global (present only inside the native shell).
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } })
    .Capacitor;
  try {
    return !!cap?.isNativePlatform?.() && cap?.getPlatform?.() === "ios";
  } catch {
    return false;
  }
}

function loadPush(): Promise<PushModule> {
  pushModule ??= import("@capacitor/push-notifications");
  return pushModule;
}

async function postToken(token: string, mode: "enable" | "refresh"): Promise<boolean> {
  const r = await fetch("/api/push/ios-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, environment: "production", mode }),
  });
  if (!r.ok) return false;
  const d = (await r.json().catch(() => null)) as { stored?: boolean } | null;
  return !!d?.stored;
}

/** Same-origin dashboard pages only; anything else in a payload is ignored. */
function openFromNotification(data: unknown) {
  const url = (data as { url?: unknown } | null)?.url;
  const target = safePushTarget(url, window.location.origin);
  if (!target) return;
  const here = window.location.pathname + window.location.search;
  if (here !== target) window.location.assign(target);
}

/** Attach the plugin's listeners once per page load. */
function ensureListeners(): Promise<void> {
  listenersReady ??= (async () => {
    const { PushNotifications } = await loadPush();
    await PushNotifications.addListener("registration", (t) => {
      const waiter = pendingRegistration;
      pendingRegistration = null;
      if (waiter) {
        waiter.resolve(t.value);
      } else {
        // A token arriving on its own (iOS refreshed it): re-send quietly.
        void postToken(t.value, "refresh").catch(() => undefined);
      }
    });
    await PushNotifications.addListener("registrationError", (err) => {
      const waiter = pendingRegistration;
      pendingRegistration = null;
      waiter?.reject(new Error(err?.error || "registration failed"));
    });
    await PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
      openFromNotification(action?.notification?.data);
    });
  })();
  return listenersReady;
}

function registerForToken(mode: "enable" | "refresh"): Promise<string> {
  registrationMode = mode;
  return new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pendingRegistration = null;
      reject(new Error("timeout"));
    }, 20000);
    pendingRegistration = {
      resolve: (t) => {
        window.clearTimeout(timer);
        resolve(t);
      },
      reject: (e) => {
        window.clearTimeout(timer);
        reject(e);
      },
    };
    void loadPush()
      .then(({ PushNotifications }) => PushNotifications.register())
      .catch((e) => pendingRegistration?.reject(e instanceof Error ? e : new Error(String(e))));
  });
}

export type EnableResult = "enabled" | "denied" | "unavailable" | "failed";

/** The customer tapped Enable. The ONLY place that asks iOS for permission. */
export async function enableNativePush(): Promise<EnableResult> {
  if (!isNativeIos()) return "unavailable";
  try {
    await ensureListeners();
    const { PushNotifications } = await loadPush();
    const perm = await PushNotifications.requestPermissions();
    if (perm.receive !== "granted") return "denied";
    const token = await registerForToken("enable");
    return (await postToken(token, "enable")) ? "enabled" : "failed";
  } catch {
    return "failed";
  } finally {
    registrationMode = "refresh";
  }
}

/** Toggle off: forget this phone on the server (iOS permission is left as it is). */
export async function disableNativePush(): Promise<boolean> {
  try {
    const r = await fetch("/api/push/ios-token", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export type NativePushState = {
  /** Inside the iPhone app AND the server side is ready (admin migration 123). */
  available: boolean;
  /** This phone's token is stored for the signed-in customer. */
  enabled: boolean;
  /** iOS permission: granted / denied / prompt. */
  permission: "granted" | "denied" | "prompt" | "unknown";
};

export async function readNativePushState(): Promise<NativePushState> {
  if (!isNativeIos()) return { available: false, enabled: false, permission: "unknown" };
  try {
    const r = await fetch("/api/push/ios-token", { cache: "no-store" });
    const d = r.ok ? ((await r.json()) as { available?: boolean; enabled?: boolean }) : null;
    let permission: NativePushState["permission"] = "unknown";
    try {
      const { PushNotifications } = await loadPush();
      const p = await PushNotifications.checkPermissions();
      permission =
        p.receive === "granted" ? "granted" : p.receive === "denied" ? "denied" : "prompt";
    } catch {
      permission = "unknown";
    }
    return { available: !!d?.available, enabled: !!d?.enabled, permission };
  } catch {
    return { available: false, enabled: false, permission: "unknown" };
  }
}

/**
 * App start, every page: listen for taps on a notification, and — only when iOS
 * permission is ALREADY granted — ask iOS for the current token so a changed one
 * reaches the server. Never prompts. The server ignores it unless this customer
 * turned this phone on.
 */
export async function startNativePushBridge(): Promise<void> {
  if (!isNativeIos()) return;
  try {
    await ensureListeners();
    const { PushNotifications } = await loadPush();
    const p = await PushNotifications.checkPermissions();
    if (p.receive === "granted" && registrationMode === "refresh" && !pendingRegistration) {
      await PushNotifications.register();
    }
  } catch {
    /* never break a page over push */
  }
}

export function pushCardDismissed(): boolean {
  try {
    return window.localStorage.getItem(CARD_KEY) === "dismissed";
  } catch {
    return false;
  }
}

export function dismissPushCard() {
  try {
    window.localStorage.setItem(CARD_KEY, "dismissed");
  } catch {
    /* private mode */
  }
}
