"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { useToast } from "@/components/toast";
import { AdminShell } from "../shell";

const FIELDS: { key: string; label: string; hint?: string; testId: string }[] = [
  { key: "commission_bp", label: "Commission (basis points, 2000 = 20%)", testId: "set-commission" },
  { key: "deposit_bp", label: "Deposit % (basis points, 3000 = 30%)", testId: "set-deposit" },
  { key: "accept_window_minutes", label: "Provider accept window (min)", testId: "set-accept" },
  { key: "lead_hours", label: "Booking lead time (hours)", testId: "set-lead" },
  { key: "client_cancel_full_hours", label: "Full-refund cancellation window (hours)", testId: "set-cancel" },
  { key: "no_show_grace_minutes", label: "No-show grace (min)", testId: "set-noshow" },
  { key: "provider_cancel_credit_cents", label: "Provider-cancel client credit (cents)", testId: "set-credit" },
  { key: "referral_credit_cents", label: "Referral reward (cents)", testId: "set-ref" },
  { key: "search_radius_km", label: "Default search radius (km)", testId: "set-radius" },
  { key: "max_search_radius_km", label: "Max search radius (km)", testId: "set-maxr" },
];

export default function AdminSettingsPage() {
  const settings = useQuery(api.adminQueries.adminSettings);
  const update = useMutation("admin:updateSettings");
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData(e.currentTarget);
      const args: Record<string, string> = {};
      for (const f of FIELDS) {
        const v = String(fd.get(f.key) ?? "").trim();
        if (v !== "") args[f.key] = v;
      }
      await update({
        commissionBp: args.commission_bp,
        depositBp: args.deposit_bp,
        acceptWindowMinutes: args.accept_window_minutes,
        leadHours: args.lead_hours,
        clientCancelFullHours: args.client_cancel_full_hours,
        noShowGraceMinutes: args.no_show_grace_minutes,
        providerCancelCreditCents: args.provider_cancel_credit_cents,
        referralCreditCents: args.referral_credit_cents,
        searchRadiusKm: args.search_radius_km,
        maxSearchRadiusKm: args.max_search_radius_km,
      });
      toast("Settings saved");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminShell title="Platform settings" titleTestId="adm-settings">
      {settings === undefined ? (
        <div className="h-96 animate-pulse rounded-[20px] bg-cream" />
      ) : (
        <form onSubmit={onSubmit} className="card max-w-2xl" data-testid="settings-form">
          <h3 className="mb-3 font-display text-lg font-semibold text-espresso">Marketplace economics</h3>
          <div className="grid gap-x-4 sm:grid-cols-2">
            {FIELDS.map((f) => (
              <div className="field" key={f.key}>
                <label htmlFor={f.testId}>{f.label}</label>
                <input
                  id={f.testId}
                  className="input"
                  type="number"
                  name={f.key}
                  defaultValue={settings[f.key] ?? ""}
                  data-testid={f.testId}
                />
                {f.hint && <p className="hint">{f.hint}</p>}
              </div>
            ))}
          </div>
          <p className="mb-3 text-xs text-ink-faint">
            Changing economics applies to new bookings only — existing bookings keep their terms.
          </p>
          <button className="btn btn-primary" type="submit" disabled={busy} data-testid="settings-save">
            {busy ? "Saving…" : "Save settings"}
          </button>
        </form>
      )}
    </AdminShell>
  );
}
