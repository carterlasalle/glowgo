"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Card, StatusPill, fmtTime, fmtMoney } from "@/components/ui";
import { Empty } from "@/components/ui";

const TABS = [
  ["all", "All"],
  ["requested", "Requests"],
  ["confirmed", "Confirmed"],
  ["completed", "Done"],
] as const;

type Tab = (typeof TABS)[number][0];

export default function ProviderBookingsPage() {
  const [tab, setTab] = useState<Tab>("all");
  const bookings = useQuery(api.queries.myBookings, { asProvider: true });

  const filtered = (bookings ?? []).filter((b) => tab === "all" || b.status === tab);
  const requestCount = (bookings ?? []).filter((b) => b.status === "requested").length;

  return (
    <div className="mx-auto max-w-2xl px-4 py-6" data-testid="pb-page">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl" data-testid="pb-title">
          Bookings
        </h1>
        <div className="flex gap-1 rounded-full border-[1.5px] border-line-strong bg-white p-1" data-testid="pb-tabs">
          {TABS.map(([value, label]) => (
            <button
              key={value}
              className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                tab === value ? "bg-espresso text-ivory" : "text-ink hover:bg-cream"
              }`}
              onClick={() => setTab(value)}
              data-testid={`tab-${value}`}
            >
              {label}
              {value === "requested" && requestCount > 0 && (
                <span className="ml-1.5 rounded-full bg-coral px-1.5 text-[11px] text-white" data-testid="req-count">
                  {requestCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {bookings === undefined && <div className="h-24 animate-pulse rounded-[20px] bg-cream" />}
        {bookings !== undefined && filtered.length === 0 && (
          <div data-testid="pb-empty">
            <Empty
              emoji="📅"
              title={tab === "all" ? "No bookings yet" : `No ${tab} bookings`}
              body={
                tab === "all"
                  ? "New requests appear here instantly."
                  : "When bookings land in this state they'll show up here."
              }
            />
          </div>
        )}
        {filtered.map((b) => (
          <Link
            key={b._id}
            href={`/provider/bookings/${b._id}`}
            className="card card-hover flex items-center justify-between"
            data-testid="pb-card"
          >
            <div className="min-w-0">
              <b className="text-sm">{fmtTime(b.scheduledStart)}</b>
              <div className="truncate text-[13px] text-ink-soft">
                {b.serviceName} · {b.otherName} · {b.address}
              </div>
              <div className="text-[11px] text-ink-faint">
                {b.ref} · {fmtMoney(b.totalCents)}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              {b.status === "requested" ? (
                <span className="pill pill-warn" data-testid="needs-response">
                  Needs response
                </span>
              ) : (
                <StatusPill status={b.status} />
              )}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
