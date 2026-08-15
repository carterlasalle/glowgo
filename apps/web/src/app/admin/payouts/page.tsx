"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { fmtMoney, StatusPill } from "@/components/ui";
import { useToast } from "@/components/toast";
import { AdminShell } from "../shell";

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const shortId = (id: string) => id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);

export default function AdminPayoutsPage() {
  const data = useQuery(api.adminQueries.adminPayouts);
  const reauth = useMutation("admin:requireAdminReauth");
  const run = useMutation("admin:runPayouts");
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function runPayouts(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      // S5: money-moving action requires password re-confirmation first
      await reauth({ adminPassword: password });
      const out = await run({});
      toast(
        out.length > 0
          ? `💸 Paid ${out.length} provider${out.length === 1 ? "" : "s"} — ${fmtMoney(out.reduce((s, p) => s + p.amountCents, 0))}`
          : "Nothing to pay — all wallets are empty",
      );
      setPassword("");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminShell title="Payouts">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="chip chip-amber" data-testid="total-pending">
          Due this cycle: <b>{data?.totalPendingLabel ?? "—"}</b>
        </span>
        <form onSubmit={runPayouts} className="flex flex-wrap items-center gap-2">
          <input
            className="input !w-56 !py-2 text-sm"
            type="password"
            placeholder="Admin password to confirm"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            data-testid="admin-password"
          />
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !password} data-testid="run-payouts">
            {busy ? "Paying…" : "Run weekly payout"}
          </button>
        </form>
      </div>

      <div className="card mb-4 overflow-x-auto">
        <h3 className="mb-3 font-display text-lg font-semibold text-espresso">Provider wallets</h3>
        <table className="w-full min-w-[420px] text-left text-sm">
          <thead>
            <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-faint">
              <th className="pb-2 pr-3 font-semibold">Provider</th>
              <th className="pb-2 pr-3 font-semibold">Balance</th>
              <th className="pb-2 font-semibold">Held in disputes</th>
            </tr>
          </thead>
          <tbody data-testid="wallet-table">
            {data === undefined && (
              <tr>
                <td colSpan={3} className="py-3">
                  <div className="h-4 animate-pulse rounded bg-cream" />
                </td>
              </tr>
            )}
            {data?.wallets.length === 0 && (
              <tr>
                <td colSpan={3} className="py-6 text-center text-sm text-ink-soft">
                  No pending balances.
                </td>
              </tr>
            )}
            {data?.wallets.map((w) => (
              <tr key={w._id} className="border-b border-line/60 last:border-0">
                <td className="py-2.5 pr-3 text-ink-soft">#{shortId(w.providerId)}</td>
                <td className="py-2.5 pr-3 font-semibold text-espresso">{fmtMoney(w.balanceCents)}</td>
                <td className="py-2.5 text-ink-soft">{fmtMoney(w.heldCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card overflow-x-auto">
        <h3 className="mb-3 font-display text-lg font-semibold text-espresso">Payout history</h3>
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead>
            <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-faint">
              <th className="pb-2 pr-3 font-semibold">When</th>
              <th className="pb-2 pr-3 font-semibold">Provider</th>
              <th className="pb-2 pr-3 font-semibold">Amount</th>
              <th className="pb-2 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody data-testid="payout-table">
            {data === undefined && (
              <tr>
                <td colSpan={4} className="py-3">
                  <div className="h-4 animate-pulse rounded bg-cream" />
                </td>
              </tr>
            )}
            {data?.payouts.map((p) => (
              <tr key={p._id} className="border-b border-line/60 last:border-0">
                <td className="py-2.5 pr-3 text-sm text-ink-soft">{fmtDate(p.createdAt)}</td>
                <td className="py-2.5 pr-3 text-ink-soft">#{shortId(p.providerId)}</td>
                <td className="py-2.5 pr-3 font-semibold text-espresso">{fmtMoney(p.amountCents)}</td>
                <td className="py-2.5">
                  <StatusPill status={p.status} />
                </td>
              </tr>
            ))}
            {data?.payouts.length === 0 && (
              <tr>
                <td colSpan={4} className="py-6 text-center text-sm text-ink-soft">
                  No payouts yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
