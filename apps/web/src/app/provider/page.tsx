"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Card, StatusPill, fmtTime, fmtTimeShort } from "@/components/ui";
import { Empty } from "@/components/ui";
import { CalendarDays, Sparkles } from "lucide-react";

export default function ProviderDashboardPage() {
  const me = useQuery(api.users.me);
  const home = useQuery(api.queries.providerHome);
  const all = useQuery(api.queries.myBookings, { asProvider: true });

  const joined = new Map<string, { serviceName: string; clientName: string }>();
  for (const b of all ?? []) {
    joined.set(b._id, { serviceName: b.serviceName, clientName: b.otherName });
  }

  const pp = me?.providerProfile ?? home?.profile ?? null;
  const status = pp?.status ?? null;
  const firstName = me?.name?.split(" ")[0] ?? "there";

  return (
    <div className="mx-auto max-w-3xl px-4 py-6" data-testid="provider-home">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl" data-testid="pd-title">
            Good glow, {firstName}
          </h1>
          <p className="text-sm text-ink-soft">
            {new Date().toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          </p>
        </div>
        {status && <StatusPill status={status} />}
      </div>

      {status === "rejected" && (
        <div className="card mb-4 !border-transparent !bg-danger-soft" data-testid="pd-rejected">
          <b className="text-danger">Application not approved</b>
          {pp?.rejectionReason && <p className="mt-1 text-sm">{pp.rejectionReason}</p>}
          <Link href="/provider/application" className="btn btn-danger btn-sm mt-3" data-testid="pd-reapply">
            Re-apply
          </Link>
        </div>
      )}

      {status === "pending" && (
        <div className="card mb-4 !border-transparent !bg-warn-soft" data-testid="pd-pending">
          <b>⏳ Your application is under review</b>
          <p className="mt-1 text-sm">
            We review applications within 1–2 business days. Set up your services and schedule while you wait.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/provider/services" className="btn btn-dark btn-sm">
              Set up services
            </Link>
            <Link href="/provider/schedule" className="btn btn-ghost btn-sm">
              Open your schedule
            </Link>
          </div>
        </div>
      )}

      {!status && (
        <div className="card mb-4 !border-transparent !bg-warn-soft" data-testid="pd-noapp">
          <b>✨ You&apos;re almost live</b>
          <p className="mt-1 text-sm">
            Submit your artist application to start taking bookings — reviewed within 1–2 business days.
          </p>
          <Link href="/provider/application" className="btn btn-primary btn-sm mt-3" data-testid="pd-apply">
            <Sparkles size={15} /> Apply to be an artist
          </Link>
        </div>
      )}

      <Card className="mb-4" data-testid="today-card">
        <div className="mb-2 flex items-center gap-2">
          <CalendarDays size={16} className="text-amber" />
          <h2 className="font-display text-xl">Today&apos;s appointments</h2>
        </div>
        {home?.today.length ? (
          <div className="flex flex-col">
            {home.today.map((b) => {
              const info = joined.get(b._id);
              return (
                <Link
                  key={b._id}
                  href={`/provider/bookings/${b._id}`}
                  className="flex items-center justify-between gap-3 border-b border-dashed border-line py-3 last:border-0 hover:bg-cream/50"
                  data-testid="today-row"
                >
                  <div className="min-w-0">
                    <b className="text-sm">
                      {fmtTimeShort(b.scheduledStart)} · {info?.serviceName ?? `Service · ${b.durationMinutes} min`}
                    </b>
                    <div className="truncate text-[13px] text-ink-soft">
                      {info?.clientName ? `${info.clientName} · ` : ""}
                      {b.address}
                    </div>
                  </div>
                  <StatusPill status={b.status} />
                </Link>
              );
            })}
          </div>
        ) : (
          <Empty
            emoji="🌤️"
            title="Nothing scheduled today"
            body="Open your schedule to add availability."
            action={
              <Link href="/provider/schedule" className="btn btn-ghost btn-sm">
                Edit schedule
              </Link>
            }
          />
        )}
      </Card>

      <Card data-testid="upcoming-card">
        <div className="mb-2 flex items-center gap-2">
          <CalendarDays size={16} className="text-sage" />
          <h2 className="font-display text-xl">Upcoming</h2>
        </div>
        {home?.upcoming.length ? (
          <div className="flex flex-col">
            {home.upcoming.map((b) => {
              const info = joined.get(b._id);
              return (
                <Link
                  key={b._id}
                  href={`/provider/bookings/${b._id}`}
                  className="flex items-center justify-between gap-3 border-b border-dashed border-line py-3 last:border-0 hover:bg-cream/50"
                  data-testid="upcoming-row"
                >
                  <div className="min-w-0">
                    <b className="text-sm">{fmtTime(b.scheduledStart)}</b>
                    <div className="truncate text-[13px] text-ink-soft">
                      {info?.serviceName ?? `Service · ${b.durationMinutes} min`}
                      {info?.clientName ? ` · ${info.clientName}` : ""}
                    </div>
                  </div>
                  <StatusPill status={b.status} />
                </Link>
              );
            })}
          </div>
        ) : (
          <Empty emoji="📭" title="No upcoming bookings" body="New requests appear here the moment they're made." />
        )}
      </Card>
    </div>
  );
}
