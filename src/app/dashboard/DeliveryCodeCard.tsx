import Link from "next/link";

/** Dashboard entry to "Delivery code" (/dashboard/delivery-code). */
export default function DeliveryCodeCard() {
  return (
    <Link
      href="/dashboard/delivery-code"
      className="group flex items-center gap-4 rounded-lg border border-mist/10 bg-ink-2 p-4 transition-colors hover:border-green"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-green text-ink" aria-hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-6 w-6">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15.75 5.25a3 3 0 0 1 3 3m3 0a6 6 0 0 1-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1 1 21.75 8.25Z"
          />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold text-mist">Got a delivery code?</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted-dark">
          If a store like Amazon sent you a code for your delivery, enter it here.
        </span>
      </span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-5 w-5 shrink-0 text-green" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
      </svg>
    </Link>
  );
}
