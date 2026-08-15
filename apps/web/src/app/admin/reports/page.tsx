"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useToast } from "@/components/toast";
import { AdminShell } from "../shell";

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function AdminReportsPage() {
  const reports = useQuery(api.adminQueries.adminReports);
  const resolveReport = useMutation("admin:resolveReport");
  const toast = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function resolve(reportId: Id<"reports">, resolution: "resolved" | "dismissed") {
    setBusyId(reportId);
    try {
      await resolveReport({ reportId, resolution });
      toast(resolution === "resolved" ? "Report resolved" : "Report dismissed");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminShell title="Reports">
      <div className="flex flex-col gap-3">
        {reports === undefined &&
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-[20px] bg-cream" />
          ))}
        {reports?.length === 0 && (
          <div className="card py-12 text-center">
            <div className="mb-2 text-4xl">🚩</div>
            <b className="text-espresso">No open reports</b>
            <p className="mt-1 text-sm text-ink-soft">All clear.</p>
          </div>
        )}
        {reports?.map((r) => (
          <div key={r._id} className="card" data-testid="report-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="text-sm text-espresso">
                {r.reporterName} reported {r.targetType} #{r.targetId}
              </b>
              <span className="text-xs text-ink-faint">{fmtDate(r.createdAt)}</span>
            </div>
            <p className="mt-1.5 text-sm text-ink">
              <b>Reason:</b> {r.reason}
            </p>
            {r.details && <p className="mt-0.5 text-sm italic text-ink-soft">“{r.details}”</p>}
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {r.bookingId && <span className="chip">booking #{r.bookingId}</span>}
              {r.providerId && <span className="chip">provider #{r.providerId}</span>}
            </div>
            <div className="mt-3 flex gap-2">
              <button
                className="btn btn-ok btn-sm"
                disabled={busyId === r._id}
                onClick={() => resolve(r._id, "resolved")}
                data-testid="report-resolve"
              >
                ✓ Resolved
              </button>
              <button
                className="btn btn-ghost btn-sm"
                disabled={busyId === r._id}
                onClick={() => resolve(r._id, "dismissed")}
                data-testid="report-dismiss"
              >
                Dismiss
              </button>
            </div>
          </div>
        ))}
      </div>
    </AdminShell>
  );
}
