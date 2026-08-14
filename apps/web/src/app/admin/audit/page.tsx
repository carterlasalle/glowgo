"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { AdminShell } from "../shell";

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const shortId = (id: string) => id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);

export default function AdminAuditPage() {
  const logs = useQuery(api.adminQueries.adminAudit);

  return (
    <AdminShell title="Audit log">
      <div className="card overflow-x-auto !p-0">
        <table className="w-full min-w-[820px] text-left text-sm" data-testid="audit-table">
          <thead>
            <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-faint">
              <th className="px-5 py-3 font-semibold">When</th>
              <th className="px-3 py-3 font-semibold">Actor</th>
              <th className="px-3 py-3 font-semibold">Action</th>
              <th className="px-3 py-3 font-semibold">Target</th>
              <th className="px-3 py-3 font-semibold">Detail</th>
              <th className="px-5 py-3 font-semibold">Chain</th>
            </tr>
          </thead>
          <tbody>
            {logs === undefined &&
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={i} className="border-b border-line/60 last:border-0">
                  <td colSpan={6} className="px-5 py-3">
                    <div className="h-4 animate-pulse rounded bg-cream" />
                  </td>
                </tr>
              ))}
            {logs?.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-12 text-center text-ink-soft">
                  No audit events yet.
                </td>
              </tr>
            )}
            {logs?.map((l) => (
              <tr key={l._id} className="border-b border-line/60 last:border-0">
                <td className="whitespace-nowrap px-5 py-2.5 text-xs text-ink-soft">{fmtTime(l.createdAt)}</td>
                <td className="px-3 py-2.5">
                  <span className="text-ink">{l.actorRole}</span>{" "}
                  <span className="text-xs text-ink-faint">#{shortId(l.actorId)}</span>
                </td>
                <td className="px-3 py-2.5">
                  <span className="chip !py-1 text-xs">{l.action}</span>
                </td>
                <td className="px-3 py-2.5 text-ink-soft">
                  {l.targetType}
                  {l.targetId ? ` #${l.targetId}` : ""}
                </td>
                <td className="max-w-[260px] truncate px-3 py-2.5 text-ink-soft" title={l.detail}>
                  {l.detail || "—"}
                </td>
                <td className="px-5 py-2.5">
                  <span
                    className="font-mono text-[10.5px] text-ink-faint"
                    title={l.prevHash}
                    data-testid={`audit-hash-${l._id}`}
                  >
                    {l.prevHash ? `${l.prevHash.slice(0, 10)}…` : "genesis"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-ink-faint">
        Entries are hash-chained (SHA-256) so tampering with the log is detectable.
      </p>
    </AdminShell>
  );
}
