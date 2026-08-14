"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Card, StatusPill, fmtMoney } from "@/components/ui";
import { Empty } from "@/components/ui";
import { Landmark, Wallet, Receipt } from "lucide-react";

export default function EarningsPage() {
  const data = useQuery(api.queries.providerEarnings);
  const me = useQuery(api.users.me);

  const wallet = data?.wallet;
  const bank = me?.providerProfile?.payoutBank;

  return (
    <div className="mx-auto max-w-2xl px-4 py-6" data-testid="earn-page">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl" data-testid="earn-title">
            Earnings
          </h1>
          <p className="text-sm text-ink-soft">Every booking you complete, tracked here.</p>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">Available balance</div>
          {wallet ? (
            <b className="font-display text-4xl" data-testid="earn-balance">
              {fmtMoney(wallet.balanceCents)}
            </b>
          ) : (
            <div className="h-10 w-28 animate-pulse rounded-xl bg-cream" />
          )}
          <div className="text-[11px] text-ink-faint">paid out weekly</div>
          {!!wallet?.heldCents && (
            <div className="text-[11px] font-semibold text-warn" data-testid="earn-held">
              {fmtMoney(wallet.heldCents)} on hold (disputes)
            </div>
          )}
        </div>
      </div>

      <Card className="mb-4" data-testid="how-paid">
        <div className="flex items-center gap-2">
          <Landmark size={16} className="text-sage" />
          <h2 className="font-display text-xl">How you get paid</h2>
        </div>
        <div className="mt-2 space-y-2 text-sm text-ink">
          <p>
            💳 <b>Deposit</b> (30% of service) — collected when the client books, refunded only per the cancellation
            policy.
          </p>
          <p>
            ✅ <b>Balance + tip</b> — charged at completion, minus our commission and payment processing (2.9% +
            30¢).
          </p>
          <p>
            📅 <b>Payouts</b> — every week, straight to your bank{" "}
            {bank ? (
              <b data-testid="payout-bank">(•••• {bank})</b>
            ) : (
              <span className="text-ink-faint">(set in profile)</span>
            )}
            .
          </p>
        </div>
      </Card>

      <Card className="mb-4">
        <div className="flex items-center gap-2">
          <Receipt size={16} className="text-amber" />
          <h2 className="font-display text-xl">Recent transactions</h2>
        </div>
        {data === undefined && <div className="mt-3 h-24 animate-pulse rounded-2xl bg-cream" />}
        {data !== undefined && data.ledger.length === 0 && (
          <div data-testid="ledger-empty">
            <Empty emoji="💰" title="No earnings yet" body="Complete your first booking to see your money here." />
          </div>
        )}
        {data !== undefined && data.ledger.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-ink-faint">
                  <th className="pb-2 pr-3 font-semibold">When</th>
                  <th className="pb-2 pr-3 font-semibold">What</th>
                  <th className="pb-2 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody data-testid="ledger">
                {data.ledger.map((l) => (
                  <tr key={l._id} className="border-b border-dashed border-line last:border-0">
                    <td className="py-2.5 pr-3 text-[13px] text-ink-soft">
                      {new Date(l.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    </td>
                    <td className="py-2.5 pr-3">{l.memo}</td>
                    <td
                      className={`py-2.5 text-right font-semibold ${l.amountCents < 0 ? "text-danger" : "text-sage"}`}
                    >
                      {fmtMoney(l.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex items-center gap-2">
          <Wallet size={16} className="text-plum-soft" />
          <h2 className="font-display text-xl">Payout history</h2>
        </div>
        {data !== undefined && data.payouts.length === 0 && (
          <p className="mt-3 text-sm text-ink-soft" data-testid="payouts-empty">
            No payouts yet — they run every week.
          </p>
        )}
        {data !== undefined && data.payouts.length > 0 && (
          <div className="mt-3 flex flex-col" data-testid="payouts">
            {data.payouts.map((p) => (
              <div
                key={p._id}
                className="flex items-center justify-between border-b border-dashed border-line py-2.5 last:border-0"
                data-testid="payout-row"
              >
                <span className="text-sm text-ink-soft">
                  {new Date(p.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                  {p.paidAt && (
                    <span className="ml-1 text-ink-faint">
                      · paid {new Date(p.paidAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  <b>{fmtMoney(p.amountCents)}</b>
                  <StatusPill status={p.status} />
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
