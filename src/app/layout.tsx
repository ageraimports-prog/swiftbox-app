import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";
import SwRegister from "@/components/SwRegister";
import TwaMarker from "@/components/TwaMarker";
import NativePushBridge from "@/components/NativePushBridge";
import { APP_STORE_ID } from "@/lib/app-stores";

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800", "900"],
});

export const metadata: Metadata = {
  title: "Swiftbox",
  description: "Track your packages and manage your Skybox.",
  manifest: "/manifest.webmanifest",
  // Safari Smart App Banner: <meta name="apple-itunes-app" content="app-id=…">.
  // Safari only — the App Store app's WKWebView never shows it.
  itunes: { appId: APP_STORE_ID },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Swiftbox",
  },
  icons: {
    icon: [
      { url: "/logos/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/logos/favicon-64.png", sizes: "64x64", type: "image/png" },
    ],
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0E1114",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${archivo.variable} antialiased`}>
        {children}
        <SwRegister />
        <TwaMarker />
        <NativePushBridge />
      </body>
    </html>
  );
}
