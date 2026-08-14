"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { fmtMoney, fmtTimeShort, StatusPill } from "@/components/ui";
import { AdminShell } from "./shell";
import { BarChart } from "./bar-chart";

export default function AdminDashboardPage() {
  const stats = useQuery(api.adminQueries.adminStats);
  const recent = useQuery(api.adminQueries.adminBookings, { status: "all" });
  const recentBookings = recent?.slice(0, 8);

  const kpis = stats
    ? [
        {
          key: "gmv",
          label: "GMV · 30 days",
          value: fmtMoney(stats.gmv30d),
          sub: `today: ${fmtMoney(stats.gmvToday)}`,
          cls: "text-coral-deep",
        },
        {
          key: "bookings",
          label: "Bookings · 30 days",
          value: String(stats.bookings30d),
          sub: `week: ${fmtMoney(stats.gmvWeek)}`,
          cls: "text-amber-deep",
        },
        {
          key: "providers",
          label: "Active providers",
          value: String(stats.activeProviders),
          sub: `${stats.pendingProviders} pending review`,
          cls: "text-sage",
        },
        {
          key: "clients",
          label: "Clients",
          value: String(stats.clientCount),
          sub: `commission: ${stats.commissionLabel}`,
          cls: "text-plum-soft",
        },
      ]
    : [];

  return (
    <AdminShell title="Marketplace dashboard" titleTestId="adm-title">
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!stats &&
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-[110px] animate-pulse rounded-[20px] bg-cream" />
          ))}
        {kpis.map((k) => (
          <div key={k.key} className="card flex flex-col justify-between">
            <div className="text-[11.5px] font-bold uppercase tracking-wider text-ink-soft">{k.label}</div>
            <div className={`font-display text-3xl font-bold ${k.cls}`} data-testid={`kpi-${k.key}`}>
              {k.value}
            </div>
            <div className="text-xs text-ink-faint">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="min-w-0">
          <div className="card mb-4">
            <div className="mb-2 flex items-baseline justify-between">
              <h3 className="font-display text-lg font-semibold text-espresso">Bookings · last 14 days</h3>
              <span className="text-[11px] text-ink-faint">hand-rolled SVG</span>
            </div>
            {stats ? (
              <BarChart data={stats.byDay} />
            ) : (
              <div className="h-[180px] animate-pulse rounded-xl bg-cream" />
            )}
          </div>

          <div className="card">
            <h3 className="mb-3 font-display text-lg font-semibold text-espresso">Recent bookings</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-faint">
                    <th className="pb-2 pr-3 font-semibold">Ref</th>
                    <th className="pb-2 pr-3 font-semibold">Client</th>
                    <th className="pb-2 pr-3 font-semibold">Provider</th>
                    <th className="pb-2 pr-3 font-semibold">Service</th>
                    <th className="pb-2 pr-3 font-semibold">When</th>
                    <th className="pb-2 pr-3 font-semibold">Total</th>
                    <th className="pb-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {!recent &&
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i} className="border-b border-line/60 last:border-0">
                        <td colSpan={7} className="py-3">
                          <div className="h-4 animate-pulse rounded bg-cream" />
                        </td>
                      </tr>
                    ))}
                  {recentBookings?.map((b) => (
                    <tr key={b._id} className="border-b border-line/60 last:border-0" data-testid="recent-row">
                      <td className="py-2.5 pr-3 text-xs text-ink-faint">{b.ref}</td>
                      <td className="py-2.5 pr-3 font-medium text-espresso">{b.clientName}</td>
                      <td className="py-2.5 pr-3 text-ink">{b.providerName}</td>
                      <td className="py-2.5 pr-3 text-sm text-ink-soft">{b.serviceName}</td>
                      <td className="py-2.5 pr-3 text-sm text-ink-soft">{fmtTimeShort(b.scheduledStart)}</td>
                      <td className="py-2.5 pr-3 font-semibold text-espresso">{fmtMoney(b.totalCents)}</td>
                      <td className="py-2.5">
                        <StatusPill status={b.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <div className="card border-transparent !bg-warn-soft">
            <h3 className="mb-2 font-display text-lg font-semibold text-espresso">Needs attention</h3>
            <div className="flex flex-col">
              <Link
                href="/admin/providers"
                className="flex items-center justify-between rounded-lg px-1 py-1.5 text-sm text-ink hover:bg-white/40"
                data-testid="attn-applications"
              >
                <span>🗂 Provider applications</span>
                <b>{stats?.pendingProviders ?? "—"}</b>
              </Link>
              <Link
                href="/admin/disputes"
                className="flex items-center justify-between rounded-lg px-1 py-1.5 text-sm text-ink hover:bg-white/40"
                data-testid="attn-disputes"
              >
                <span>⚖️ Open disputes</span>
                <b>{stats?.openDisputes ?? "—"}</b>
              </Link>
              <Link
                href="/admin/reports"
                className="flex items-center justify-between rounded-lg px-1 py-1.5 text-sm text-ink hover:bg-white/40"
                data-testid="attn-reports"
              >
                <span>🚩 Open reports</span>
                <b>{stats?.openReports ?? "—"}</b>
              </Link>
            </div>
          </div>

          <div className="card">
            <h3 className="mb-2 font-display text-lg font-semibold text-espresso">Supply funnel</h3>
            <div className="flex flex-col gap-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-soft">Applications</span>
                <b className="text-espresso">{stats?.conversionApps ?? "—"}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-soft">Approved</span>
                <b className="text-espresso">{stats?.conversionApproved ?? "—"}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-soft">With a booking</span>
                <b className="text-espresso">{stats?.conversionBooked ?? "—"}</b>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
