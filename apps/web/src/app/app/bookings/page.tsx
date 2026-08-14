"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Card, StatusPill, fmtTime, fmtMoney } from "@/components/ui";
import { Empty } from "@/components/ui";

export default function BookingsPage() {
  const bookings = useQuery(api.queries.myBookings, { asProvider: false });

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <h1 className="mb-4 text-3xl" data-testid="bookings-title">
        My bookings
      </h1>
      <div className="flex flex-col gap-3">
        {bookings === undefined && <div className="h-24 animate-pulse rounded-[20px] bg-cream" />}
        {bookings?.length === 0 && (
          <div data-testid="no-bookings">
            <Empty
              emoji="🌞"
              title="No bookings yet"
              body="Find an artist and book your first glow."
              action={
                <Link href="/app" className="btn btn-primary btn-sm">
                  Find a tan
                </Link>
              }
            />
          </div>
        )}
        {bookings?.map((b) => (
          <Link key={b._id} href={`/app/bookings/${b._id}`} className="card card-hover flex items-center justify-between" data-testid="booking-card">
            <div>
              <b>
                {b.businessName} · {b.serviceName}
              </b>
              <div className="text-sm text-ink-soft">{fmtTime(b.scheduledStart)}</div>
              <div className="text-xs text-ink-faint">{b.ref}</div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <StatusPill status={b.status} />
              <span className="text-xs text-ink-soft">{fmtMoney(b.totalCents)}</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
