"use client";

import * as React from "react";
import {
  addressLine2,
  miamiAddressFields,
  miamiAddressText,
  oceanAddressFields,
  oceanAddressLine2,
  oceanAddressText,
  type AddressField,
} from "@/lib/miami-address";
import { OCEAN_FEES_SHORT, OCEAN_MINIMUM_RULE, OCEAN_OPEN_NOW, OCEAN_SCHEDULE } from "@/lib/ocean-copy";
import { OCEAN_RATE_PER_LB } from "@/lib/ocean-rate";

// Company line is intentionally omitted from the address for now. If the
// warehouse later requires the company name on the package, flip
// INCLUDE_COMPANY to true — both the display and the clipboard honor it.
const COMPANY = "Swiftbox T&T";
const INCLUDE_COMPANY = false;

/**
 * What "Copy" puts on the clipboard: the same seven labelled fields as the
 * screen, in checkout order (src/lib/miami-address.ts), one per line.
 */
function buildCopyBlock(text: string): string {
  return INCLUDE_COMPANY ? `Company: ${COMPANY}\n${text}` : text;
}

type Accent = "green" | "blue";

/** Air is green (unchanged); Ocean is blue — both already used elsewhere in the app (e.g. the calculator's split bar). */
const ACCENT: Record<Accent, { badge: string; button: string; buttonActive: string; highlight: string }> = {
  green: {
    badge: "bg-green/10 text-green",
    button: "border border-green/40 text-green hover:bg-green/10",
    buttonActive: "bg-green/15 text-green",
    highlight: "font-bold text-green",
  },
  blue: {
    badge: "bg-blue-400/10 text-blue-400",
    button: "border border-blue-400/40 text-blue-400 hover:bg-blue-400/10",
    buttonActive: "bg-blue-400/15 text-blue-400",
    highlight: "font-bold text-blue-400",
  },
};

function AddressBlock({
  badge,
  accent,
  fields,
  copyBlock,
  copyLabel,
}: {
  badge: string;
  accent: Accent;
  fields: AddressField[];
  copyBlock: string;
  copyLabel: string;
}) {
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const a = ACCENT[accent];

  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyBlock);
    } catch {
      // Fallback for browsers without the async clipboard API.
      const ta = document.createElement("textarea");
      ta.value = copyBlock;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        /* ignore */
      }
      document.body.removeChild(ta);
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="rounded-lg border border-mist/10 bg-ink-2 p-4">
      <div className="flex items-center justify-between">
        <span className={`rounded-sm px-2 py-0.5 text-xs font-bold ${a.badge}`}>
          {badge}
        </span>
        <button
          type="button"
          onClick={copy}
          aria-live="polite"
          className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
            copied ? a.buttonActive : a.button
          }`}
        >
          {copied ? "Copied ✓" : copyLabel}
        </button>
      </div>

      <dl className="mt-3 divide-y divide-mist/10 text-sm">
        {INCLUDE_COMPANY && (
          <div className="flex items-baseline gap-3 py-1.5">
            <dt className="w-28 flex-none text-xs font-semibold uppercase tracking-wide text-muted-dark">
              Company
            </dt>
            <dd className="font-semibold text-mist">{COMPANY}</dd>
          </div>
        )}
        {fields.map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-3 py-1.5">
            <dt className="w-28 flex-none text-xs font-semibold uppercase tracking-wide text-muted-dark">
              {label}
            </dt>
            <dd
              className={
                label === "Address line 2"
                  ? a.highlight
                  : label === "Full name"
                    ? "font-semibold text-mist"
                    : "text-mist"
              }
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function ShippingAddress({
  accountNo,
  customerName,
}: {
  accountNo: string;
  customerName: string;
}) {
  return (
    <section>
      <h2 className="sb-disp mb-1 text-lg text-mist">Your shipping address</h2>

      <div className="flex flex-col gap-5 sm:grid sm:grid-cols-2 sm:gap-4">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-widest text-green">Air</p>
          <p className="mb-3 text-xs text-muted-dark">
            Use this as your US delivery address when you shop online. Enter each
            line in the matching box at checkout. Always include Address line 2 —{" "}
            <span className="font-semibold text-mist">{addressLine2(accountNo)}</span>{" "}
            — it&apos;s how we know the package is yours.
          </p>
          <AddressBlock
            badge="MIAMI"
            accent="green"
            copyLabel="Copy"
            fields={miamiAddressFields(customerName, accountNo)}
            copyBlock={buildCopyBlock(miamiAddressText(customerName, accountNo))}
          />
        </div>

        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-widest text-blue-400">Ocean</p>
          <p className="mb-3 text-xs text-muted-dark">
            Shipping something big or heavy? Use this address instead — same rules:
            always include Address line 2 —{" "}
            <span className="font-semibold text-mist">{oceanAddressLine2(accountNo)}</span>{" "}
            — it&apos;s how we know the package is yours.
            <br />
            Anything sent here goes by sea, never by air. Under 10 lb or need it fast? Use your Air address.
            <br />
            {OCEAN_OPEN_NOW} {OCEAN_SCHEDULE} US${OCEAN_RATE_PER_LB.toFixed(2)}/lb {OCEAN_FEES_SHORT}. {OCEAN_MINIMUM_RULE}
          </p>
          <AddressBlock
            badge="MIAMI"
            accent="blue"
            copyLabel="Copy all"
            fields={oceanAddressFields(customerName, accountNo)}
            copyBlock={buildCopyBlock(oceanAddressText(customerName, accountNo))}
          />
        </div>
      </div>
    </section>
  );
}
