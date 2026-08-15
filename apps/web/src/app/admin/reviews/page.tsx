"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Stars } from "@/components/ui";
import { useToast } from "@/components/toast";
import { AdminShell } from "../shell";

const TABS = ["all", "visible", "hidden"] as const;

export default function AdminReviewsPage() {
  const [status, setStatus] = useState<(typeof TABS)[number]>("all");
  const reviews = useQuery(api.adminQueries.adminReviews, { status });
  const moderate = useMutation("admin:moderateReview");
  const toast = useToast();
  const [busyId, setBusyId] = useState<Id<"reviews"> | null>(null);

  async function toggle(reviewId: Id<"reviews">, next: "visible" | "hidden") {
    setBusyId(reviewId);
    try {
      await moderate({ reviewId, status: next });
      toast(next === "hidden" ? "Review hidden" : "Review restored");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminShell title="Reviews">
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-full border border-line bg-white p-1" data-testid="review-tabs">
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
        {reviews === undefined &&
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-32 animate-pulse rounded-[20px] bg-cream" />
          ))}
        {reviews?.length === 0 && (
          <div className="card py-12 text-center">
            <div className="mb-2 text-4xl">⭐</div>
            <b className="text-espresso">No {status} reviews</b>
          </div>
        )}
        {reviews?.map((r) => (
          <div key={r._id} className="card" data-testid="review-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <b className="text-sm text-espresso">{r.clientName}</b>{" "}
                <span className="text-xs text-ink-faint">
                  on {r.bookingRef} · {new Date(r.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Stars rating={r.rating} />
                {r.flagged && <span className="badge">auto-flagged</span>}
              </div>
            </div>
            {r.title && <p className="mt-2 text-sm font-semibold text-espresso">{r.title}</p>}
            <p className="mt-0.5 text-sm text-ink-soft">{r.body}</p>
            {r.reply && (
              <p className="mt-2 rounded-xl bg-cream px-3 py-2 text-[13px] text-ink">
                <b>Reply:</b> {r.reply}
              </p>
            )}
            <div className="mt-3">
              {r.status === "visible" ? (
                <button
                  className="btn btn-danger btn-sm"
                  disabled={busyId === r._id}
                  onClick={() => toggle(r._id, "hidden")}
                  data-testid="review-hide"
                >
                  Hide review
                </button>
              ) : (
                <button
                  className="btn btn-ok btn-sm"
                  disabled={busyId === r._id}
                  onClick={() => toggle(r._id, "visible")}
                  data-testid="review-show"
                >
                  Restore
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </AdminShell>
  );
}
