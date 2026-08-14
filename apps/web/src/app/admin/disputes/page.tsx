"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { AdminShell } from "../shell";

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function AdminDisputesPage() {
  const disputes = useQuery(api.adminQueries.adminDisputes);

  return (
    <AdminShell title="Disputes" titleTestId="adm-disputes">
      <div className="flex flex-col gap-3">
        {disputes === undefined &&
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-[20px] bg-cream" />
          ))}
        {disputes?.length === 0 && (
          <div className="card py-12 text-center" data-testid="no-disputes">
            <div className="mb-2 text-4xl">⚖️</div>
            <b className="text-espresso">No open disputes</b>
            <p className="mt-1 text-sm text-ink-soft">You&apos;re all caught up.</p>
          </div>
        )}
        {disputes?.map((d) => (
          <Link
            key={d._id}
            href={`/admin/disputes/${d._id}`}
            className="card card-hover flex flex-wrap items-center justify-between gap-2"
            data-testid="dispute-card"
          >
            <div className="min-w-0">
              <b className="text-espresso">
                {d.bookingRef} · {d.clientName} vs {d.providerName}
              </b>
              <div className="mt-0.5 truncate text-sm text-ink-soft">{d.reason}</div>
              <div className="text-xs text-ink-faint">opened {fmtDate(d.createdAt)}</div>
            </div>
            <span className="pill pill-warn shrink-0">open</span>
          </Link>
        ))}
      </div>
    </AdminShell>
  );
}
