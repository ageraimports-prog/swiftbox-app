import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { DELIVERY_CODE_NOT_READY, listMyDeliveryCodes, type MyDeliveryCodes } from "@/lib/delivery-code";
import DeliveryCodeForm from "./DeliveryCodeForm";

export const metadata: Metadata = { title: "Delivery code · Swiftbox" };
export const dynamic = "force-dynamic";

/**
 * "Delivery code" — a store (Amazon mostly) sometimes gives the customer a
 * one-time code for the delivery. They enter it here with the tracking number
 * and it is passed on at once (src/lib/delivery-code.ts → the admin).
 */
export default async function DeliveryCodePage() {
  const session = await getSession();
  if (!session) redirect("/login?next=/dashboard/delivery-code");
  let mine: MyDeliveryCodes = { ready: false, rows: [] };
  let failed = false;
  try {
    mine = await listMyDeliveryCodes(session.id);
  } catch {
    failed = true;
  }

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

      <h1 className="sb-disp text-2xl text-mist">Delivery code</h1>
      <p className="text-sm leading-relaxed text-muted-dark">
        Some stores, like Amazon, send you a one-time code for the delivery of your order. Enter it here with the
        tracking number and we&apos;ll pass it on straight away.
      </p>

      {failed ? (
        <p className="rounded-lg border border-mist/10 bg-ink-2 p-4 text-sm text-mist">
          We couldn&apos;t load this page just now. Please try again.
        </p>
      ) : mine.ready ? (
        <DeliveryCodeForm initial={mine.rows} />
      ) : (
        <p className="rounded-lg border border-mist/10 bg-ink-2 p-4 text-sm text-mist">{DELIVERY_CODE_NOT_READY}</p>
      )}
    </div>
  );
}
