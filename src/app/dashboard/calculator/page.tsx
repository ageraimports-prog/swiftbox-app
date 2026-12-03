import type { Metadata } from "next";
import Link from "next/link";
import { fetchEstimateOptions } from "@/lib/estimate";
import CostCalculator from "./CostCalculator";
import TryAgain from "./TryAgain";
import { UNAVAILABLE_TEXT } from "@/lib/estimate-core";

export const metadata: Metadata = { title: "Check my cost · Swiftbox" };
export const dynamic = "force-dynamic";

type Search = { item?: string; w?: string; v?: string; to?: string };

/**
 * "Check my cost" — the website calculator inside the app. The choices and
 * wording come from the website (src/lib/estimate.ts); if it can't be reached
 * the screen says so and offers Try again — it never shows a figure of its own.
 * ?item=&w=&v=&to= prefill it, like a swiftboxtt.com/calculator link.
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

      <div>
        <h1 className="sb-disp text-2xl text-mist">Check my cost</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-dark">
          Freight, fuel, insurance, duty and VAT — what a package will cost to your door, in TT$ and US$.
        </p>
        {options && (
          <p className="mt-3 inline-flex rounded-full border border-mist/10 bg-ink-2 px-3.5 py-1.5 text-[13px] font-semibold text-mist">
            {options.rateLine}
          </p>
        )}
      </div>

      {options ? (
        <CostCalculator
          options={options}
          initial={{
            item: typeof sp.item === "string" ? sp.item : "",
            weight: typeof sp.w === "string" ? sp.w : "",
            value: typeof sp.v === "string" ? sp.v : "",
            to: sp.to === "tobago" ? "tobago" : "trinidad",
          }}
        />
      ) : (
        <section role="alert" className="rounded-lg border border-mist/10 bg-ink-2 p-5 text-center">
          <p className="text-sm font-semibold text-mist">{UNAVAILABLE_TEXT}</p>
          <TryAgain />
        </section>
      )}
    </div>
  );
}
