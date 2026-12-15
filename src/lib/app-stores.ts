/**
 * The Swiftbox apps in the stores — the ONE place both listing URLs live.
 * Read by the root layout's Safari Smart App Banner tag, the "Get the iPhone
 * app" strip, and /install (install-env.ts re-exports the Play half).
 */

/** iPhone app "Swiftbox TT" (SwiftboxIOS, a Capacitor shell loading this site). */
export const APP_STORE_ID = "6842314086";
export const APP_STORE_URL = `https://apps.apple.com/app/id${APP_STORE_ID}`;

/** Android app (a Trusted Web Activity of this site). */
export const ANDROID_PACKAGE = "com.swiftboxtt.app";
export const GOOGLE_PLAY_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
