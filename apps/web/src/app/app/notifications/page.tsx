"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { Card, fmtTime } from "@/components/ui";
import { Empty } from "@/components/ui";
import { useToast } from "@/components/toast";
import { BellRing, CheckCheck } from "lucide-react";

const KIND_LABEL: Record<string, string> = {
  booking_confirmed: "Booking confirmed",
  booking_declined: "Booking declined",
  booking_expired: "Booking expired",
  booking_completed: "Booking update",
  confirm_requested: "Payment",
  message: "Message",
  application: "Application",
  no_show: "No-show",
  referral: "Reward",
};

export default function NotificationsPage() {
  const notifications = useQuery(api.queries.myNotifications);
  const markRead = useMutation("social:markNotificationsRead");
  const toast = useToast();

  const unread = (notifications ?? []).filter((n) => !n.readAt).length;

  return (
    <div className="mx-auto max-w-2xl px-4 py-6" data-testid="notif-page">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl" data-testid="notif-title">
            Inbox
          </h1>
          <p className="text-sm text-ink-soft">
            Booking updates, messages from clients, and payout news land here.
          </p>
        </div>
        {!!unread && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              try {
                await markRead();
                toast("All caught up ✨");
              } catch (err: any) {
                toast(err?.message ?? "Could not mark as read");
              }
            }}
            data-testid="mark-read"
          >
            <CheckCheck size={15} /> Mark all read
          </button>
        )}
      </div>

      {notifications === undefined && (
        <div className="flex flex-col gap-3">
          <div className="h-24 animate-pulse rounded-[20px] bg-cream" />
          <div className="h-24 animate-pulse rounded-[20px] bg-cream" />
        </div>
      )}

      {notifications !== undefined && notifications.length === 0 && (
        <Card data-testid="notif-empty">
          <Empty
            emoji="🔕"
            title="All quiet"
            body="Booking updates, messages, and payouts will show up here."
          />
        </Card>
      )}

      {notifications !== undefined && notifications.length > 0 && (
        <div className="flex flex-col gap-3">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-faint" data-testid="notif-count">
            {unread > 0 ? `${unread} unread` : "All read"}
          </span>
          {notifications.map((n) => (
            <div
              key={n._id}
              className={`card flex items-center gap-3 ${
                n.readAt ? "" : "!border-amber"
              }`}
              data-testid="notif"
            >
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                  n.readAt ? "bg-cream text-ink-soft" : "bg-warn-soft text-warn"
                }`}
              >
                <BellRing size={17} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <b className="text-sm" data-testid="notif-title-text">
                    {n.title}
                  </b>
                  {!n.readAt && (
                    <span className="h-2 w-2 rounded-full bg-coral" data-testid="notif-dot" />
                  )}
                  {KIND_LABEL[n.kind] && n.kind !== "application" && (
                    <span className="chip !px-2 !py-0.5 text-[10.5px] uppercase tracking-wide">
                      {KIND_LABEL[n.kind]}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-sm text-ink-soft">{n.body}</p>
                <span className="text-[11px] text-ink-faint">{fmtTime(n.createdAt)}</span>
              </div>
              {n.link && (
                <Link href={n.link} className="btn btn-ghost btn-sm shrink-0" data-testid="notif-link">
                  View
                </Link>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
