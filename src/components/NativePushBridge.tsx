"use client";

import { useEffect } from "react";
import { startNativePushBridge } from "@/lib/native-push";

/**
 * iPhone app only (renders nothing, does nothing anywhere else): opens the page a
 * tapped notification points to, and re-sends this phone's push token on start when
 * iOS permission is already granted. Never asks for permission. In the root layout
 * so a notification tap is handled whatever page the app opened on.
 */
export default function NativePushBridge() {
  useEffect(() => {
    void startNativePushBridge();
  }, []);
  return null;
}
