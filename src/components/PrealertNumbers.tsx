import { formatTracking } from "@/lib/packageDisplay";

/** What the app receives for one pre-alert, number by number (src/lib/prealert-parcels-server.ts). */
export type PrealertParcelsView = {
  state: "received" | "partial" | "waiting" | "no_number";
  matched: number;
  total: number;
  label: string;
  numbers: { number: string; received: boolean; ref: string | null; description: string | null }[];
  hint: string | null;
};

/**
 * Each tracking number of a pre-alert on its own line (Brent, 2026-12-12): a tick with
 * the package's SWF / WR and description, or "Waiting to match". Only these two words
 * ever — never a place, transit, customs or invoice state.
 */
export default function PrealertNumbers({ parcels }: { parcels: PrealertParcelsView }) {
  return (
    <ul className="mt-2 flex flex-col gap-1.5" data-testid="prealert-numbers">
      {parcels.numbers.map((n) => (
        <li key={n.number} className="flex items-start gap-2 text-xs">
          {n.received ? (
            <span aria-label="Received" className="mt-px shrink-0 font-bold text-green">✓</span>
          ) : (
            <span aria-hidden className="mt-px shrink-0 text-muted-dark">○</span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block break-all font-mono text-mist" title={n.number}>{formatTracking(n.number)}</span>
            {n.received ? (
              <span className="block text-muted-dark">
                {n.ref}
                {n.description ? ` · ${n.description}` : ""}
              </span>
            ) : (
              <span className="block text-muted-dark">Waiting to match</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
