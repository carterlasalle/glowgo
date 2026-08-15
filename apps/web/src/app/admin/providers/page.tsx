"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { fmtMoney, StatusPill } from "@/components/ui";
import { useToast } from "@/components/toast";
import { AdminShell } from "../shell";

type ProviderApp = Doc<"providerProfiles"> & { email: string };

const TABS = ["pending", "approved", "rejected", "all"] as const;

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function AdminProvidersPage() {
  const [status, setStatus] = useState<(typeof TABS)[number]>("pending");
  const providers = useQuery(api.adminQueries.adminProviders, { status });

  return (
    <AdminShell title="Provider applications" titleTestId="adm-providers">
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-full border border-line bg-white p-1" data-testid="provider-tabs">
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
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3">
        {providers === undefined &&
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-40 animate-pulse rounded-[20px] bg-cream" />
          ))}
        {providers?.length === 0 && (
          <div className="card py-12 text-center">
            <div className="mb-2 text-4xl">🗂</div>
            <b className="text-espresso">No {status} applications</b>
            <p className="mt-1 text-sm text-ink-soft">Nothing to review right now.</p>
          </div>
        )}
        {providers?.map((p) => <ProviderCard key={p._id} p={p} />)}
      </div>
    </AdminShell>
  );
}

function ProviderCard({ p }: { p: ProviderApp }) {
  const review = useMutation("admin:reviewProviderApplication");
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function act(action: "approve" | "reject" | "suspend" | "restore") {
    setBusy(true);
    try {
      await review({ providerUserId: p.userId, action, note });
      toast(
        action === "approve" ? `✓ ${p.businessName} approved & verified`
        : action === "reject" ? `✕ ${p.businessName} rejected`
        : action === "suspend" ? `${p.businessName} suspended`
        : `${p.businessName} restored`,
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
      setNote("");
    }
  }

  return (
    <div className="card" data-testid="app-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-plum font-display text-lg font-bold text-[#f3e7ee]">
            {p.businessName?.[0]?.toUpperCase() ?? "?"}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-espresso">{p.businessName}</b>
              <StatusPill status={p.status} />
            </div>
            <div className="text-sm text-ink-soft">
              {p.tagline || "—"} · {p.radiusKm} km radius
            </div>
            <div className="text-xs text-ink-faint">
              {p.email} · applied {fmtDate(p._creationTime)}
            </div>
          </div>
        </div>
        {p.verifiedAt && (
          <span className="chip chip-sage text-xs" data-testid="verified-chip">
            ✓ Licensed & insured · verified {fmtDate(p.verifiedAt)}
          </span>
        )}
      </div>

      <div className="mt-3 grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
        <div className="flex flex-col gap-1 text-ink-soft">
          <span>
            📜 License: <b className="text-ink">{p.licenseType}</b>
            {p.licenseNumber && (
              <span className="text-ink-faint">
                {" "}
                ({p.licenseNumber} · {p.licenseState})
              </span>
            )}
          </span>
          <span>
            🛡 Insurance: <b className="text-ink">{p.insuranceCarrier}</b>
            {p.insuranceExpiry && <span className="text-ink-faint"> · exp {p.insuranceExpiry}</span>}
          </span>
          <span>
            🧴 Sanitation: <b className="text-ink">{p.sanitationCert}</b>
          </span>
        </div>
        <div className="flex flex-col gap-1 text-ink-soft">
          <span>
            📍 Base: <b className="text-ink">{p.baseAddress}</b>
          </span>
          <span>
            💲 Travel: <b className="text-ink">{fmtMoney(p.perKmRateCents)}/km</b> beyond {p.freeRadiusKm} km free
          </span>
          {p.bio && <span className="line-clamp-2">🧑 {p.bio}</span>}
        </div>
      </div>

      {p.status === "pending" && (
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            act("approve");
          }}
          data-testid="review-form"
        >
          <input
            className="input min-w-0 flex-1 !py-2 text-sm"
            placeholder="Verification note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            data-testid="note"
          />
          <button className="btn btn-ok btn-sm" type="submit" disabled={busy} data-testid="approve-btn">
            ✓ Approve & verify
          </button>
          <button
            className="btn btn-danger btn-sm"
            type="button"
            disabled={busy}
            onClick={() => act("reject")}
            data-testid="reject-btn"
          >
            ✕ Reject
          </button>
        </form>
      )}
      {p.status === "approved" && (
        <div className="mt-3 flex items-center gap-2">
          <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => act("suspend")} data-testid="suspend-btn">
            Suspend
          </button>
          <span className="text-xs text-ink-faint">Suspending cancels future bookings with full refunds.</span>
        </div>
      )}
      {p.status === "suspended" && (
        <div className="mt-3">
          <button className="btn btn-ok btn-sm" disabled={busy} onClick={() => act("restore")} data-testid="restore-btn">
            Restore
          </button>
        </div>
      )}
      {p.status === "rejected" && (
        <div className="mt-3">
          {p.rejectionReason && (
            <p className="mb-2 rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">
              Rejection note: {p.rejectionReason}
            </p>
          )}
          <button className="btn btn-ok btn-sm" disabled={busy} onClick={() => act("approve")} data-testid="reapprove-btn">
            Approve after all
          </button>
        </div>
      )}
    </div>
  );
}
