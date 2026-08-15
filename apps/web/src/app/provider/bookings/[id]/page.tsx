"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Card, StatusPill, Stars, fmtMoney, fmtTime, fmtTimeShort } from "@/components/ui";
import { useToast } from "@/components/toast";
import { Check, X, Play, KeyRound, UserX, MessageSquare } from "lucide-react";

export default function ProviderBookingDetailPage() {
  const params = useParams<{ id: string }>();
  const bookingId = params.id as Id<"bookings">;
  const router = useRouter();
  const toast = useToast();

  const data = useQuery(api.queries.bookingDetail, { bookingId });
  const acceptBooking = useMutation("bookings:acceptBooking");
  const declineBooking = useMutation("bookings:declineBooking");
  const startBooking = useMutation("bookings:startBooking");
  const issueConfirmCode = useMutation("bookings:issueConfirmCode");
  const markNoShow = useMutation("bookings:markNoShow");
  const replyToReview = useMutation("social:replyToReview");
  const sendMessage = useMutation("social:sendMessage");

  const [freshCode, setFreshCode] = useState<string | null>(null);
  const [evidence, setEvidence] = useState("");
  const [reply, setReply] = useState("");
  const [msg, setMsg] = useState("");

  if (!data) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center text-ink-soft">
        <div className="mb-2 text-4xl">🌙</div>
        <b className="text-ink">Booking not found</b>
      </div>
    );
  }

  const b = data.booking;
  const estNet = Math.max(0, b.totalCents - b.commissionCents - b.processingCents);
  const showCode = b.status === "in_progress" && !!b.confirmCode;
  const activeCode = b.confirmCode || freshCode || "";

  return (
    <div className="mx-auto max-w-2xl px-4 py-6" data-testid="pb-detail">
      <div className="mb-3 flex items-center gap-2">
        <Link href="/provider/bookings" className="btn btn-ghost btn-sm">
          ← Bookings
        </Link>
        <StatusPill status={b.status} data-testid="booking-status" />
        <span className="ml-auto text-xs text-ink-faint">{b.ref}</span>
      </div>

      {b.status === "requested" && (
        <div className="card mb-4 !border-transparent !bg-warn-soft" data-testid="requested-banner">
          <b>⏳ {data.clientName} is waiting on your confirmation</b>
          <p className="mt-1 text-sm">
            Accept to lock in the booking — decline gives the client a full refund. Requests expire after 60
            minutes.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="btn btn-primary"
              onClick={async () => {
                try {
                  await acceptBooking({ bookingId });
                  toast("Booking confirmed — see you then!");
                  router.refresh();
                } catch (err: any) {
                  toast(err?.message ?? "Could not accept");
                }
              }}
              data-testid="accept-btn"
            >
              <Check size={16} /> Accept booking
            </button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                if (!confirm("Decline and fully refund the client?")) return;
                try {
                  await declineBooking({ bookingId });
                  toast("Declined — client refunded");
                  router.refresh();
                } catch (err: any) {
                  toast(err?.message ?? "Could not decline");
                }
              }}
              data-testid="decline-btn"
            >
              <X size={16} /> Decline
            </button>
          </div>
        </div>
      )}

      <Card className="mb-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl">{data.service?.name ?? "Service"}</h2>
            <div className="mt-0.5 text-sm text-ink-soft" data-testid="client-name">
              {data.clientName} · {b.durationMinutes} min
            </div>
          </div>
          {b.status === "requested" && b.expiresAt && (
            <span className="text-[11px] text-warn">expires {fmtTimeShort(b.expiresAt)}</span>
          )}
        </div>
        <hr className="my-4 border-line" />
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-faint">When</div>
            <b>{fmtTime(b.scheduledStart)}</b>
            <div className="mt-2 text-[11px] uppercase tracking-wide text-ink-faint">Where</div>
            <b className="text-[13px]">{b.address}</b>
            <div className="mt-1 text-xs text-ink-soft">
              📍 {b.distanceKm.toFixed(1)} km · client tz {b.clientTz}
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-faint">Payout to you</div>
            <b className="text-sage" data-testid="est-net">
              {fmtMoney(b.providerShareCents > 0 ? b.providerShareCents : estNet)}
            </b>
            <div className="mt-1 text-[11px] text-ink-faint">
              est. net: {fmtMoney(b.totalCents)} − commission {fmtMoney(b.commissionCents)} − processing{" "}
              {fmtMoney(b.processingCents)}
            </div>
            <div className="mt-2 text-[11px] uppercase tracking-wide text-ink-faint">Deposit already paid</div>
            <b className="text-sage">{fmtMoney(b.depositCents)}</b>
          </div>
        </div>
        {b.notes && (
          <p className="mt-4 rounded-xl bg-cream px-3 py-2 text-sm" data-testid="notes">
            📝 &ldquo;{b.notes}&rdquo;
          </p>
        )}
        {data.prepGuide && (
          <div className="mt-3 rounded-xl bg-cream p-3 text-sm" data-testid="prep-guide">
            <b className="text-xs">🧴 Prep checklist to share</b>
            <p className="mt-1">{data.prepGuide}</p>
          </div>
        )}

        {b.status === "confirmed" && (
          <button
            className="btn btn-ok mt-4"
            onClick={async () => {
              try {
                await startBooking({ bookingId });
                toast("Service started — arrival logged");
                router.refresh();
              } catch (err: any) {
                toast(err?.message ?? "Could not start");
              }
            }}
            data-testid="start-btn"
          >
            <Play size={16} /> Start service
          </button>
        )}

        {b.status === "in_progress" && (
          <div className="mt-4 rounded-2xl border-[1.5px] border-dashed border-line-strong p-4" data-testid="complete-row">
            {showCode || freshCode ? (
              <div data-testid="code-box">
                <b>🔑 Confirmation code — read this to your client:</b>
                <div
                  className="mt-1 font-display text-6xl font-bold tracking-[10px] text-coral-deep"
                  data-testid="confirm-code"
                >
                  {activeCode}
                </div>
                <p className="mt-2 text-xs text-ink-soft">
                  Your client enters this on their phone to approve payment. The balance is charged only after they
                  confirm — no more chasing cash.
                </p>
              </div>
            ) : (
              <button
                className="btn btn-ok"
                onClick={async () => {
                  try {
                    const code = await issueConfirmCode({ bookingId });
                    setFreshCode(code);
                    toast("Show this code to your client");
                  } catch (err: any) {
                    toast(err?.message ?? "Could not finish service");
                  }
                }}
                data-testid="complete-btn"
              >
                <KeyRound size={16} /> Finish service — get confirmation code
              </button>
            )}
            <hr className="my-4 border-line" />
            <div>
              <b className="text-sm !text-danger">Client didn&apos;t show?</b>
              <p className="mt-1 text-xs text-ink-soft">
                You must have started the service first. The balance is charged, and you can dispute this.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  className="input grow"
                  placeholder="No-show evidence (what happened, photo link) — required"
                  value={evidence}
                  onChange={(e) => setEvidence(e.target.value)}
                  minLength={10}
                  data-testid="noshow-evidence"
                />
                <button
                  className="btn btn-danger"
                  disabled={evidence.trim().length < 10}
                  onClick={async () => {
                    if (!confirm("Mark client as no-show? The balance will be charged.")) return;
                    try {
                      await markNoShow({ bookingId, evidence: evidence.trim() });
                      toast("Marked as no-show — balance charged");
                      router.refresh();
                    } catch (err: any) {
                      toast(err?.message ?? "Could not mark no-show");
                    }
                  }}
                  data-testid="noshow-btn"
                >
                  <UserX size={15} /> Client no-show
                </button>
              </div>
            </div>
          </div>
        )}
      </Card>

      {data.addons.length > 0 && (
        <Card className="mb-4">
          <h3 className="font-display text-lg">Add-ons</h3>
          <div className="mt-2 flex flex-col">
            {data.addons.map((a) => (
              <div key={a._id} className="flex items-center justify-between border-b border-dashed border-line py-2 text-sm last:border-0">
                <span>{a.name}</span>
                <b>+{fmtMoney(a.priceCents)}</b>
              </div>
            ))}
          </div>
        </Card>
      )}

      {data.review && (
        <Card className="mb-4" data-testid="review-card">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg">Client review</h3>
            <span className="text-[11px] text-ink-faint">{fmtTime(data.review.createdAt)}</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <Stars rating={data.review.rating} />
            <b className="text-sm">{data.review.title}</b>
          </div>
          <p className="mt-1 text-sm">{data.review.body}</p>
          {data.review.tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {data.review.tags.map((t) => (
                <span key={t} className="chip chip-sage !px-2.5 !py-0.5 text-xs">
                  {t}
                </span>
              ))}
            </div>
          )}
          {data.review.reply ? (
            <div className="mt-3 rounded-xl border-l-4 border-amber bg-cream p-3 text-sm" data-testid="review-reply">
              <b>Your reply:</b> {data.review.reply}
            </div>
          ) : (
            <div className="mt-3 flex gap-2" data-testid="review-reply-form">
              <input
                className="input grow"
                placeholder="Reply to this review…"
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                data-testid="review-reply-input"
              />
              <button
                className="btn btn-dark btn-sm"
                disabled={!reply.trim()}
                onClick={async () => {
                  try {
                    await replyToReview({ reviewId: data.review!._id, reply: reply.trim() });
                    setReply("");
                    toast("Reply posted");
                    router.refresh();
                  } catch (err: any) {
                    toast(err?.message ?? "Could not reply");
                  }
                }}
                data-testid="review-reply-submit"
              >
                Reply
              </button>
            </div>
          )}
        </Card>
      )}

      <Card>
        <div className="flex items-center gap-2">
          <MessageSquare size={16} className="text-plum-soft" />
          <h3 className="font-display text-lg">Chat with {data.clientName}</h3>
        </div>
        <div className="mt-3 flex max-h-80 flex-col gap-2 overflow-y-auto" data-testid="chat">
          {data.messages.length === 0 && (
            <p className="py-4 text-center text-sm text-ink-soft">No messages yet — say hi 👋</p>
          )}
          {data.messages.map((m) => (
            <div
              key={m._id}
              className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-sm ${
                m.kind === "system"
                  ? "self-center rounded-full bg-warn-soft px-4 py-1 text-xs text-warn"
                  : m.senderId === b.providerId
                    ? "self-end bg-espresso text-ivory"
                    : "self-start border border-line bg-white"
              }`}
              data-testid="msg"
            >
              {m.kind === "system" ? (
                m.body
              ) : (
                <>
                  {m.body}
                  <small className="mt-0.5 block text-[11px] opacity-55">
                    {m.senderId === b.providerId ? "You" : data.clientName} · {fmtTimeShort(m.createdAt)}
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
            <input
              className="input grow !rounded-full"
              placeholder={`Message ${data.clientName}…`}
              value={msg}
              onChange={(e) => setMsg(e.target.value)}
              maxLength={2000}
              data-testid="chat-input"
            />
            <button className="btn btn-dark btn-sm" type="submit">
              Send
            </button>
          </form>
        )}
      </Card>
    </div>
  );
}
