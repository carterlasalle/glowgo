"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { fmtMoney, fmtTime, StatusPill } from "@/components/ui";
import { AdminShell } from "../shell";

const TABS = [
  "all",
  "requested",
  "confirmed",
  "in_progress",
  "completed",
  "disputed",
  "no_show",
  "refunded",
  "cancelled",
] as const;

const LABELS: Record<string, string> = {
  all: "All",
  requested: "Requested",
  confirmed: "Confirmed",
  in_progress: "In progress",
  completed: "Completed",
  disputed: "Disputed",
  no_show: "No-show",
  refunded: "Refunded",
  cancelled: "Cancelled",
};

export default function AdminBookingsPage() {
  const [status, setStatus] = useState<(typeof TABS)[number]>("all");
  const bookings = useQuery(api.adminQueries.adminBookings, { status });

  return (
    <AdminShell title="Bookings">
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-full border border-line bg-white p-1" data-testid="booking-tabs">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setStatus(t)}
            className={`whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
              status === t ? "bg-espresso text-ivory" : "text-ink-soft hover:bg-cream"
            }`}
            data-testid={`tab-${t}`}
            aria-pressed={status === t}
          >
            {LABELS[t]}
          </button>
        ))}
      </div>

      <div className="card overflow-x-auto !p-0">
        <table className="w-full min-w-[760px] text-left text-sm" data-testid="adm-bookings">
          <thead>
            <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-faint">
              <th className="px-5 py-3 font-semibold">Ref</th>
              <th className="px-3 py-3 font-semibold">Client</th>
              <th className="px-3 py-3 font-semibold">Provider</th>
              <th className="px-3 py-3 font-semibold">Service</th>
              <th className="px-3 py-3 font-semibold">Scheduled</th>
              <th className="px-3 py-3 font-semibold">Total</th>
              <th className="px-5 py-3 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {bookings === undefined &&
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i} className="border-b border-line/60 last:border-0">
                  <td colSpan={7} className="px-5 py-3">
                    <div className="h-4 animate-pulse rounded bg-cream" />
                  </td>
                </tr>
              ))}
            {bookings?.length === 0 && (
              <tr>
                <td colSpan={7} className="px-5 py-12 text-center">
                  <div className="mb-1 text-3xl">📅</div>
                  <b className="text-espresso">No {LABELS[status].toLowerCase()} bookings</b>
                </td>
              </tr>
            )}
            {bookings?.map((b) => (
              <tr key={b._id} className="border-b border-line/60 last:border-0">
                <td className="px-5 py-2.5 text-xs text-ink-faint">{b.ref}</td>
                <td className="px-3 py-2.5 font-medium text-espresso">{b.clientName}</td>
                <td className="px-3 py-2.5 text-ink">{b.providerName}</td>
                <td className="px-3 py-2.5 text-ink-soft">{b.serviceName}</td>
                <td className="px-3 py-2.5 text-sm text-ink-soft">{fmtTime(b.scheduledStart)}</td>
                <td className="px-3 py-2.5 font-semibold text-espresso">{fmtMoney(b.totalCents)}</td>
                <td className="px-5 py-2.5">
                  <StatusPill status={b.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
