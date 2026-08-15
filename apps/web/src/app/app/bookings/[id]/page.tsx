"use client";

import { Component, ReactNode, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { Card, StatusPill, fmtTime, fmtTimeShort, fmtMoney, Stars } from "@/components/ui";
import { useToast } from "@/components/toast";
import type { Id } from "@/convex/_generated/dataModel";

const TIP_OPTIONS = [500, 1000, 1500, 2000];

class Boundary extends Component<{ children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { err: String((e as Error)?.message ?? e).slice(0, 200) };
  }
  render() {
    if (this.state.err) {
      return (
        <div className="mx-auto max-w-2xl px-4 py-12 text-center" data-testid="not-found">
          <h1 className="font-display text-3xl">Booking not found</h1>
          <p className="mt-2 text-ink-soft">It may have been removed, or you don&apos;t have access to it.</p>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function BookingDetailPage() {
  const params = useParams<{ id: string }>();
  const bookingId = params.id as Id<"bookings">;

  return (
    <Boundary>
      <InnerPage bookingId={bookingId} />
    </Boundary>
  );
}

function InnerPage({ bookingId }: { bookingId: Id<"bookings"> }) {
  const router = useRouter();
  const toast = useToast();
  const data = useQuery(api.queries.bookingDetail, { bookingId });
  const confirmBooking = useMutation("bookings:confirmBooking");
  const cancelBooking = useMutation("bookings:clientCancelBooking");
  const openDispute = useMutation("admin:openDispute");
  const sendMessage = useMutation("social:sendMessage");
  const createReview = useMutation("social:createReview");

  const [code, setCode] = useState("");
  const [tip, setTip] = useState(0);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const [rating, setRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewBody, setReviewBody] = useState("");
  const [reviewTags, setReviewTags] = useState<string[]>([]);

  const b = data?.booking;
  if (!b) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center text-ink-soft">
        <div className="mb-2 text-4xl">🌙</div>
        <b className="text-ink">Booking not found</b>
      </div>
    );
  }
  const needsConfirm = b.status === "in_progress" && !!b.confirmCode;

  return (
    <div className="mx-auto max-w-2xl px-4 py-6" data-testid="booking-detail">
      <div className="mb-3 flex items-center gap-2">
        <Link href="/app/bookings" className="btn btn-ghost btn-sm">
          ← My bookings
        </Link>
        <StatusPill status={b.status} data-testid="booking-status" />
        <span className="ml-auto text-xs text-ink-faint">{b.ref}</span>
      </div>

      {b.status === "requested" && (
        <div className="card mb-4 border-transparent !bg-warn-soft" data-testid="requested-notice">
          <b>⏳ Awaiting {data.businessName}&apos;s confirmation</b>
          <p className="mt-1 text-sm">
            Your deposit is protected. If they don&apos;t respond within 60 minutes, it&apos;s automatically refunded.
          </p>
        </div>
      )}

      <Card className="mb-4">
        <div className="flex items-start gap-4">
          {data.providerPhoto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.providerPhoto} alt="" className="h-16 w-16 rounded-2xl object-cover" />
          ) : null}
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl">{data.businessName}</h2>
            <div className="text-sm text-ink-soft">
              {data.service?.name} · {b.durationMinutes} min · {b.address}
            </div>
            {b.notes && (
              <p className="mt-2 rounded-xl bg-cream px-3 py-2 text-sm">“{b.notes}”</p>
            )}
          </div>
        </div>
        <hr className="my-4 border-line" />
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-faint">When</div>
            <b>{fmtTime(b.scheduledStart)}</b>
            <div className="mt-2 text-[11px] uppercase tracking-wide text-ink-faint">Travel</div>
            <b>{b.distanceKm.toFixed(1)} km</b>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-faint">Deposit paid</div>
            <b className="text-sage">{fmtMoney(b.depositCents)}</b>
            <div className="mt-2 text-[11px] uppercase tracking-wide text-ink-faint">Balance</div>
            <b>{fmtMoney(b.balanceCents)}</b>
          </div>
        </div>
        {data.prepGuide && (
          <div className="mt-4 rounded-xl bg-cream p-3 text-sm" data-testid="prep-guide">
            <b className="text-xs">🧴 Prep checklist</b>
            <p className="mt-1">{data.prepGuide}</p>
          </div>
        )}
      </Card>

      {needsConfirm && (
        <Card className="mb-4 border-amber !bg-gradient-to-br !from-amber/10 !to-coral/5" data-testid="confirm-box">
          <h3 className="font-display text-xl">✨ Service finished — confirm to pay</h3>
          <p className="mt-1 text-sm text-ink-soft">
            Your artist showed you a 4-digit code. Enter it to complete the booking and charge the balance. Add a tip
            if they earned it!
          </p>
          <div className="mt-3 flex flex-col gap-3" data-testid="confirm-form">
            <input
              className="input text-center text-2xl tracking-[8px]"
              inputMode="numeric"
              maxLength={4}
              placeholder="••••"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              data-testid="confirm-code-input"
            />
            <div className="flex flex-wrap gap-2">
              {TIP_OPTIONS.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`chip cursor-pointer ${tip === t ? "!bg-amber !text-white" : ""}`}
                  onClick={() => setTip(tip === t ? 0 : t)}
                  data-testid={`tip-${t}`}
                >
                  {fmtMoney(t)}
                </button>
              ))}
              <input
                className="input !w-28"
                type="number"
                min={0}
                placeholder="Custom"
                value={tip || ""}
                onChange={(e) => setTip(Number(e.target.value) || 0)}
                data-testid="tip-input"
              />
            </div>
            <button
              className="btn btn-primary btn-lg"
              onClick={async () => {
                try {
                  await confirmBooking({ bookingId, code, tipCents: tip });
                  toast("Payment confirmed — enjoy your glow!");
                  router.refresh();
                } catch (err: any) {
                  toast(err?.message ?? "Could not confirm");
                }
              }}
              data-testid="confirm-submit"
            >
              Confirm & pay {fmtMoney(b.balanceCents)}
            </button>
            <p className="text-[11px] text-ink-faint">
              Balance {fmtMoney(b.balanceCents)} charged to the card on file. You can dispute within 72h.
            </p>
          </div>
        </Card>
      )}

      {b.status === "completed" && !data.review && (
        <Card className="mb-4" data-testid="review-box">          <h3 className="font-display text-xl">How was your glow?</h3>
          <div className="mt-2 flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} className={`text-3xl ${n <= rating ? "text-amber" : "text-ink-faint"}`} onClick={() => setRating(n)} data-testid={`star-${n}`}>
                ★
              </button>
            ))}
          </div>
          <input className="input mt-3" placeholder="Even color, on time…" value={reviewTitle} onChange={(e) => setReviewTitle(e.target.value)} data-testid="review-title" />
          <textarea className="input mt-2" rows={3} placeholder="How did it go?" value={reviewBody} onChange={(e) => setReviewBody(e.target.value)} data-testid="review-body" />
          <div className="mt-2 flex flex-wrap gap-2">
            {["even color", "on time", "great prep", "professional", "long lasting", "natural look"].map((t) => (
              <button
                key={t}
                type="button"
                className={`chip cursor-pointer ${reviewTags.includes(t) ? "!bg-sage-soft" : ""}`}
                onClick={() => setReviewTags(reviewTags.includes(t) ? reviewTags.filter((x) => x !== t) : [...reviewTags, t])}
              >
                {t}
              </button>
            ))}
          </div>
          <button
            className="btn btn-primary mt-3"
            onClick={async () => {
              try {
                await createReview({ bookingId, rating, title: reviewTitle, body: reviewBody, tags: reviewTags });
                toast("Thanks for reviewing your glow!");
                router.refresh();
              } catch (err: any) {
                toast(err?.message ?? "Review failed");
              }
            }}
            data-testid="review-submit"
          >
            Post review
          </button>
        </Card>
      )}

      {data.review && b.status === "reviewed" && (
        <Card className="mb-4" data-testid="my-review">
          <div className="flex items-center justify-between">
            <b>Your review</b>
            <span className="stars">{"★".repeat(data.review.rating)}</span>
          </div>
          <p className="mt-1 font-semibold">{data.review.title}</p>
          <p className="text-sm text-ink-soft">{data.review.body}</p>
          {data.review.tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {data.review.tags.map((t) => (
                <span key={t} className="chip chip-sage">
                  {t}
                </span>
              ))}
            </div>
          )}
        </Card>
      )}

      {data.review?.reply && (
        <div className="mb-4 rounded-xl border-l-4 border-amber bg-cream p-3 text-sm" data-testid="provider-reply">
          <b>{data.businessName} replied:</b> {data.review.reply}
        </div>
      )}

      <Card className="mb-4">
        <h3 className="font-display text-lg">Chat with {data.businessName}</h3>
        <div className="mt-3 flex max-h-80 flex-col gap-2 overflow-y-auto" data-testid="chat">
          {data.messages.map((m) => (
            <div
              key={m._id}
              className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-sm ${
                m.kind === "system"
                  ? "self-center rounded-full bg-warn-soft px-4 py-1 text-xs text-warn"
                  : m.senderId === b.clientId
                    ? "self-end bg-espresso text-ivory"
                    : "self-start border border-line bg-white"
              }`}
              data-testid="msg"
            >
              {m.kind === "system" ? m.body : (
                <>
                  {m.body}
                  <small className="mt-0.5 block text-[11px] opacity-55">
                    {m.senderId === b.clientId ? "You" : data.businessName} · {fmtTimeShort(m.createdAt)}
                  </small>
                </>
              )}
            </div>
          ))}
        </div>
        {b.status !== "cancelled" && b.status !== "refunded" && (
          <form
            className="mt-3 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!msg.trim()) return;
              try {
                await sendMessage({ bookingId, body: msg });
                setMsg("");
              } catch (err: any) {
                toast(err?.message ?? "Send failed");
              }
            }}
            data-testid="chat-form"
          >
            <input className="input grow !rounded-full" placeholder={`Message ${data.businessName}…`} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={2000} data-testid="chat-input" />
            <button className="btn btn-dark btn-sm" type="submit">
              Send
            </button>
          </form>
        )}
      </Card>

      {(b.status === "requested" || b.status === "confirmed" || b.status === "in_progress") && (
        <Card className="mb-4 !border-danger-soft">
          <h3 className="font-display text-lg !text-danger">Need to cancel?</h3>
          <div className="mt-2 flex gap-2">
            <input className="input grow" placeholder="Why are you cancelling?" value={reason} onChange={(e) => setReason(e.target.value)} data-testid="cancel-reason" />
            <button
              className="btn btn-danger"
              onClick={async () => {
                try {
                  await cancelBooking({ bookingId, reason });
                  toast("Booking cancelled");
                  router.refresh();
                } catch (err: any) {
                  toast(err?.message ?? "Cancel failed");
                }
              }}
              data-testid="cancel-submit"
            >
              Cancel booking
            </button>
          </div>
          <p className="mt-1 text-[11px] text-ink-faint">
            ≥24h before start: full deposit refund. &lt;24h: 50% back, 50% to your artist.
          </p>
        </Card>
      )}

      {(b.status === "completed" || b.status === "no_show" || b.status === "in_progress") && (
        <Card className="mb-4">
          <h3 className="font-display text-lg">Something wrong?</h3>
          <div className="mt-2 flex gap-2">
            <input className="input grow" placeholder="Describe the issue" value={reason} onChange={(e) => setReason(e.target.value)} data-testid="dispute-reason" />
            <button
              className="btn btn-ghost"
              onClick={async () => {
                if (!reason.trim()) return;
                try {
                  await openDispute({ bookingId, reason });
                  toast("Dispute opened — our team reviews within 48h.");
                  router.refresh();
                } catch (err: any) {
                  toast(err?.message ?? "Could not open dispute");
                }
              }}
              data-testid="dispute-submit"
            >
              Open a dispute
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}
