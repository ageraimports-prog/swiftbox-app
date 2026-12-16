import type { Metadata } from "next";
import Link from "next/link";
import { fetchEstimateOptions } from "@/lib/estimate";
import CalculatorShell from "./CalculatorShell";

export const metadata: Metadata = { title: "Check my cost · Swiftbox" };
export const dynamic = "force-dynamic";

type Search = { item?: string; w?: string; v?: string; to?: string; mode?: string };

/**
 * "Check my cost" — the website calculator inside the app, plus a second
 * shipping method priced locally (CalculatorShell.tsx picks which). The Air
 * choices and wording still come from the website (src/lib/estimate.ts); if it
 * can't be reached the screen says so and offers Try again — it never shows a
 * figure of its own. ?item=&w=&v=&to= prefill Air, like a swiftboxtt.com/calculator
 * link; ?mode= picks which shipping method starts selected.
 */
export default async function CalculatorPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const options = await fetchEstimateOptions();

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/dashboard"
        className="flex w-fit items-center gap-1.5 text-sm font-semibold text-muted-dark transition-colors hover:text-mist"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
        </svg>
        Dashboard
      </Link>

      <h1 className="sb-disp text-2xl text-mist">Check my cost</h1>

      <CalculatorShell
        options={options}
        initial={{
          item: typeof sp.item === "string" ? sp.item : "",
          weight: typeof sp.w === "string" ? sp.w : "",
          value: typeof sp.v === "string" ? sp.v : "",
          to: sp.to === "tobago" ? "tobago" : "trinidad",
        }}
        initialModeParam={typeof sp.mode === "string" ? sp.mode : ""}
      />
    </div>
  );
}
