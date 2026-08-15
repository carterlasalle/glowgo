"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { fmtMoney, fmtTime, fmtTimeShort } from "@/components/ui";
import { useToast } from "@/components/toast";
import { AdminShell } from "../../shell";

const RESOLUTIONS = [
  { value: "full_refund", label: "Full refund — client wins" },
  { value: "partial_refund", label: "Partial refund" },
  { value: "no_refund", label: "No refund — provider wins" },
  { value: "rejected", label: "Dismiss dispute" },
] as const;

const RESOLUTION_LABEL: Record<string, string> = {
  full_refund: "Full refund — client won",
  partial_refund: "Partial refund granted",
  no_refund: "No refund — provider won",
  rejected: "Dismissed",
};

export default function AdminDisputeDetailPage() {
  const params = useParams<{ id: string }>();
  const disputeId = params.id as Id<"disputes">;
  const router = useRouter();
  const toast = useToast();

  const data = useQuery(api.adminQueries.adminDisputeDetail, { disputeId });
  const reauth = useMutation("admin:requireAdminReauth");
  const resolve = useMutation("admin:resolveDispute");

  const [resolution, setResolution] = useState<(typeof RESOLUTIONS)[number]["value"]>("full_refund");
  const [refund, setRefund] = useState("0");
  const [notes, setNotes] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  if (data === undefined) {
    return (
      <AdminShell title="Dispute">
        <div className="h-64 animate-pulse rounded-[20px] bg-cream" />
      </AdminShell>
    );
  }

  if (data === null) {
    return (
      <AdminShell title="Dispute">
        <div className="card py-12 text-center">
          <div className="mb-2 text-4xl">🤷</div>
          <b className="text-espresso">Dispute not found</b>
          <div className="mt-3">
            <Link href="/admin/disputes" className="btn btn-ghost btn-sm">
              ← All disputes
            </Link>
          </div>
        </div>
      </AdminShell>
    );
  }

  const { dispute, booking, clientName, providerName, messages } = data;
  const resolved = dispute.status !== "open";

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      // S5: money-moving actions require password re-confirmation first
      await reauth({ adminPassword: password });
      await resolve({
        disputeId,
        resolution,
        refundCents: Math.round((Number(refund) || 0) * 100),
        notes,
      });
      toast("Dispute resolved");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const senderName = (senderId: Id<"users">) => {
    if (booking && senderId === booking.clientId) return clientName;
    if (booking && senderId === booking.providerId) return providerName;
    return "GlowGo";
  };

  return (
    <AdminShell title={`${booking?.ref ?? "Dispute"} dispute`} titleTestId="dispute-detail">
      <Link href="/admin/disputes" className="mb-3 inline-block text-sm text-ink-soft hover:text-espresso">
        ← All disputes
      </Link>

      <div className="card mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b className="text-espresso">
            {clientName} vs {providerName}
          </b>
          {resolved ? (
            <span className="pill pill-ok">{RESOLUTION_LABEL[dispute.resolution] ?? "Resolved"}</span>
          ) : (
            <span className="pill pill-warn">open</span>
          )}
        </div>
        <p className="mt-2 text-sm text-ink">
          <b>Client&apos;s claim:</b> {dispute.reason}
        </p>
        {booking && (
          <>
            <hr className="my-3 border-line" />
            <div className="grid gap-4 text-sm sm:grid-cols-2">
              <div className="flex flex-col gap-1 text-ink-soft">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-ink-faint">Booking</span>
                <b className="text-ink">
                  {booking.ref} · {fmtTime(booking.scheduledStart)} · {booking.durationMinutes} min
                </b>
                <span>📍 {booking.address}</span>
                {booking.notes && <span className="text-ink-faint">“{booking.notes}”</span>}
              </div>
              <div className="flex flex-col gap-1 text-ink-soft">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-ink-faint">Money</span>
                <span>
                  Deposit paid: <b className="text-ink">{fmtMoney(booking.depositCents)}</b>
                </span>
                <span>
                  Balance charged: <b className="text-ink">{fmtMoney(booking.balanceCents)}</b>
                  {booking.tipCents > 0 && <span className="text-ink-faint"> · tip {fmtMoney(booking.tipCents)}</span>}
                </span>
                <span>
                  Provider earned: <b className="text-ink">{fmtMoney(booking.providerShareCents)}</b>
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {messages.length > 0 && (
        <div className="card mb-4">
          <h3 className="mb-3 font-display text-lg font-semibold text-espresso">Thread</h3>
          <div className="flex max-h-60 flex-col gap-2 overflow-y-auto pr-1">
            {messages.map((m) => (
              <div
                key={m._id}
                className={`rounded-2xl px-3.5 py-2 text-sm ${
                  m.kind === "system" ? "self-center bg-cream text-xs text-ink-faint" : "bg-ivory"
                }`}
                data-testid="msg"
              >
                {m.kind === "system" ? (
                  m.body
                ) : (
                  <>
                    <b className="text-ink">{senderName(m.senderId)}:</b>{" "}
                    <span className="text-ink-soft">{m.body}</span>{" "}
                    <small className="text-xs text-ink-faint">{fmtTimeShort(m.createdAt)}</small>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <h3 className="mb-3 font-display text-lg font-semibold text-espresso">Resolve</h3>
        {resolved ? (
          <div className="text-sm text-ink-soft">
            <p>
              Decision: <b className="text-ink">{RESOLUTION_LABEL[dispute.resolution] ?? dispute.resolution}</b>
              {dispute.refundCents > 0 && <> · refund {fmtMoney(dispute.refundCents)}</>}
            </p>
            {dispute.notes && (
              <p className="mt-1 rounded-xl bg-cream px-3 py-2">
                <b>Notes:</b> {dispute.notes}
              </p>
            )}
          </div>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-3" data-testid="resolve-form">
            <div className="field mb-0">
              <label htmlFor="resolution">Decision</label>
              <select
                id="resolution"
                className="input !py-2.5"
                value={resolution}
                onChange={(e) => setResolution(e.target.value as (typeof RESOLUTIONS)[number]["value"])}
                data-testid="resolution"
              >
                {RESOLUTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field mb-0">
              <label htmlFor="refund">Refund amount ($) — for partial/full</label>
              <input
                id="refund"
                className="input !py-2.5"
                type="number"
                min={0}
                step={1}
                value={refund}
                onChange={(e) => setRefund(e.target.value)}
                data-testid="refund"
              />
            </div>
            <div className="field mb-0">
              <label htmlFor="resolve-notes">Notes (visible to both parties)</label>
              <textarea
                id="resolve-notes"
                className="input !py-2.5"
                rows={2}
                placeholder="Decision rationale…"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                data-testid="resolve-notes"
              />
            </div>
            <div className="field mb-0">
              <label htmlFor="admin-password">Confirm admin password *</label>
              <input
                id="admin-password"
                className="input !py-2.5"
                type="password"
                required
                placeholder="Re-confirm your admin password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                data-testid="admin-password"
              />
            </div>
            <div>
              <button className="btn btn-primary" type="submit" disabled={busy} data-testid="resolve-submit">
                {busy ? "Resolving…" : "Resolve dispute"}
              </button>
            </div>
          </form>
        )}
      </div>
    </AdminShell>
  );
}
