"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Card, Stars, fmtMoney, fmtTime, fmtTimeShort } from "@/components/ui";
import { useToast } from "@/components/toast";
import { Heart, MapPin } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

export default function ProviderDetailPage() {
  const params = useParams<{ id: string }>();
  const providerId = params.id as Id<"users">;
  const router = useRouter();
  const toast = useToast();

  const detail = useQuery(api.queries.providerDetail, { userId: providerId });
  const requestBooking = useMutation("requestBooking:requestBooking");
  const toggleFavorite = useMutation("social:toggleFavorite");

  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [addons, setAddons] = useState<string[]>([]);
  const [time, setTime] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [notes, setNotes] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const service = detail?.services.find((s) => s._id === serviceId) ?? detail?.services[0];
  const duration = (service?.durationMinutes ?? 30) + addons.reduce((sum, id) => {
    const a = detail?.addons.find((x) => x._id === id);
    return sum + (a?.durationMinutes ?? 0);
  }, 0);

  const slots = useQuery(
    api.queries.providerSlots,
    service ? { providerUserId: providerId, date, durationMin: duration } : "skip",
  );

  const days = useMemo(() => {
    const out: { iso: string; label: string; day: number }[] = [];
    for (let i = 0; i < 14; i++) {
      const d = new Date(Date.now() + i * 86400000);
      out.push({
        iso: d.toISOString().slice(0, 10),
        label: i === 0 ? "Today" : d.toLocaleDateString("en-US", { weekday: "short" }),
        day: d.getDate(),
      });
    }
    return out;
  }, []);

  if (!detail) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center text-ink-soft">
        <div className="mb-2 text-4xl">🌙</div>
        <b className="text-ink">Provider not found</b>
      </div>
    );
  }

  const total =
    (service?.priceCents ?? 0) +
    addons.reduce((s, id) => s + (detail.addons.find((a) => a._id === id)?.priceCents ?? 0), 0);
  const deposit = Math.round((total * 30) / 100);

  async function geocode(q: string) {
    const res = await fetch(`http://127.0.0.1:3211/geocode?q=${encodeURIComponent(q)}`);
    if (!res.ok) throw new Error("Address not found");
    return res.json();
  }

  async function confirmBooking() {
    if (!service || !time || !address || !coords) return;
    setBusy(true);
    try {
      const result = await requestBooking({
        providerUserId: providerId,
        serviceId: service._id,
        addonIds: addons as Id<"addons">[],
        start: new Date(`${date}T${time}:00`).getTime(),
        address,
        lat: coords.lat,
        lng: coords.lng,
        notes,
        clientTz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        idemKey: "web-" + crypto.randomUUID(),
      });
      toast("Booking requested! Deposit protected — provider has 60 min to confirm.");
      // hard navigation: router.push is unreliable after cross-origin fetches in
      // the E2E context — a full load always lands on the booking detail.
      window.location.href = `/app/bookings/${result.bookingId}`;
    } catch (err: any) {
      toast(err?.message ?? "Booking failed");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-6" data-testid="provider-detail">
      <div className="mb-3 flex items-center gap-2">
        <Link href="/app" className="btn btn-ghost btn-sm">
          ← Back
        </Link>
        <button
          className="btn btn-ghost btn-sm ml-auto"
          onClick={async () => {
            const on = await toggleFavorite({ providerUserId: providerId });
            toast(on ? "Saved to favorites" : "Removed from favorites");
          }}
          data-testid="fav-toggle"
        >
          <Heart size={15} /> Save
        </button>
      </div>

      <Card className="mb-4">
        <div className="flex gap-5">
          {detail.profile.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={detail.profile.photoUrl} alt="" className="h-28 w-28 rounded-3xl object-cover" />
          ) : (
            <div className="flex h-28 w-28 items-center justify-center rounded-3xl bg-cream text-4xl">☀️</div>
          )}
          <div className="min-w-0 flex-1">
            <h1 data-testid="provider-name">{detail.profile.businessName}</h1>
            <div className="flex items-center gap-2 text-sm text-ink-soft">
              <Stars rating={detail.profile.avgRating} />
              <span>
                {detail.profile.avgRating.toFixed(1)} · {detail.profile.ratingCount} reviews
              </span>
            </div>
            <p className="text-sm text-ink-soft">{detail.profile.tagline}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {detail.profile.verifiedAt && (
                <>
                  <span className="badge">✓ Licensed</span>
                  <span className="badge">🛡 Insured</span>
                  <span className="badge">🧴 Sanitation certified</span>
                </>
              )}
              <span className="chip">Serves within {Math.round(detail.profile.radiusKm)} km</span>
              <span className="chip chip-amber">🎯 {detail.profile.bookingCount} bookings</span>
            </div>
            <p className="mt-2 text-sm text-ink">{detail.profile.bio}</p>
          </div>
        </div>
      </Card>

      <Card className="mb-4">
        <h2 className="font-display text-xl">Services</h2>
        <div className="mt-2 flex flex-col gap-2">
          {detail.services.map((s) => (
            <label
              key={s._id}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border-2 p-3 transition-colors ${
                serviceId === s._id || (!serviceId && s._id === detail.services[0]._id)
                  ? "border-coral bg-warn-soft/40"
                  : "border-transparent bg-cream/50 hover:bg-cream"
              }`}
              data-testid="service-item"
            >
              <div>
                <b>{s.name}</b>
                <div className="text-xs text-ink-soft">
                  {s.durationMinutes} min · {s.description}
                </div>
                {s.prepGuide && (
                  <div className="mt-1 text-[11px] text-warn">🧴 Prep: {s.prepGuide}</div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <b>{fmtMoney(s.priceCents)}</b>
                <input
                  type="radio"
                  name="service"
                  checked={serviceId === s._id || (!serviceId && s._id === detail.services[0]._id)}
                  onChange={() => {
                    setServiceId(s._id);
                    setTime(null);
                  }}
                  data-testid="service-radio"
                />
              </div>
            </label>
          ))}
        </div>
        <h2 className="mt-4 font-display text-xl">Add-ons</h2>
        <div className="mt-2 flex flex-col gap-2">
          {detail.addons.map((a) => (
            <label key={a._id} className="flex cursor-pointer items-center justify-between rounded-2xl bg-cream/50 p-3">
              <div>
                <b>{a.name}</b>
                <div className="text-xs text-ink-soft">{a.durationMinutes > 0 ? `${a.durationMinutes} min · ` : ""}adds to your tan</div>
              </div>
              <div className="flex items-center gap-2">
                <b>{fmtMoney(a.priceCents)}</b>
                <input
                  type="checkbox"
                  checked={addons.includes(a._id)}
                  onChange={(e) =>
                    setAddons(e.target.checked ? [...addons, a._id] : addons.filter((x) => x !== a._id))
                  }
                  data-testid="addon-check"
                />
              </div>
            </label>
          ))}
        </div>
      </Card>

      <Card className="mb-4">
        <h2 className="font-display text-xl">Pick a time</h2>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-2" data-testid="day-strip">
          {days.map((d) => (
            <button
              key={d.iso}
              className={`shrink-0 rounded-2xl border-[1.5px] px-3.5 py-2.5 text-center text-[13px] font-semibold ${
                date === d.iso ? "border-espresso bg-espresso text-ivory" : "border-line-strong bg-white"
              }`}
              onClick={() => {
                setDate(d.iso);
                setTime(null);
              }}
              data-testid={`day-${d.iso}`}
            >
              <small className="block text-[11px] font-medium opacity-70">{d.label}</small>
              {d.day}
            </button>
          ))}
        </div>
        <div className="mt-3" data-testid="slot-area">
          {slots === undefined && <div className="h-20 animate-pulse rounded-2xl bg-cream" />}
          {slots !== undefined && slots.length === 0 && (
            <p className="text-sm text-ink-soft" data-testid="slots-empty">
              No available times on this day. Try another date.
            </p>
          )}
          {slots && slots.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2" data-testid="slot-grid">
              {slots.map((s) => (
                <button
                  key={s}
                  className={`rounded-xl border-[1.5px] py-2.5 text-sm font-semibold transition-all ${
                    time === new Date(s).toTimeString().slice(0, 5)
                      ? "border-coral bg-coral text-white shadow-[0_4px_14px_rgba(255,107,74,.4)]"
                      : "border-line-strong bg-white hover:border-amber hover:bg-warn-soft"
                  }`}
                  onClick={() => setTime(new Date(s).toTimeString().slice(0, 5))}
                  data-testid="slot"
                >
                  {fmtTimeShort(s)}
                </button>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Card className="mb-4">
        <h2 className="font-display text-xl">Where should they go?</h2>
        <div className="mt-2 flex gap-2">
          <input
            className="input grow"
            placeholder="Home, office, hotel address…"
            value={address}
            onChange={async (e) => {
              setAddress(e.target.value);
              try {
                const g = await geocode(e.target.value);
                setCoords({ lat: g.lat, lng: g.lng });
              } catch {
                setCoords(null);
              }
            }}
            data-testid="booking-address"
          />
          <button
            className="btn btn-ghost"
            onClick={() => {
              if (navigator.geolocation) {
                navigator.geolocation.getCurrentPosition((pos) => {
                  setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                  setAddress(`My location (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`);
                });
              }
            }}
            data-testid="use-my-location"
          >
            <MapPin size={16} />
          </button>
        </div>
        <textarea
          className="input mt-2"
          rows={2}
          placeholder="Notes for your artist (optional): skin sensitivities, occasion…"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          data-testid="booking-notes"
        />
      </Card>

      <button
        className="btn btn-primary btn-lg btn-block"
        disabled={!time || !address || !coords}
        onClick={() => setSheetOpen(true)}
        data-testid="book-cta"
      >
        {time ? `Book ${time}` : "Pick a time to continue"}
      </button>

      <AnimatePresence>
        {sheetOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-[79] bg-espresso/45"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSheetOpen(false)}
            />
            <motion.div
              className="fixed inset-x-0 bottom-0 z-[80] rounded-t-3xl bg-ivory p-6 pb-8 shadow-2xl"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 300, damping: 32 }}
              data-testid="book-sheet"
            >
              <div className="mx-auto mb-4 h-1.5 w-11 rounded-full bg-line-strong" />
              <h3 className="font-display text-xl">Review your booking</h3>
              <div className="mt-3">
                <div className="flex justify-between border-b border-dashed border-line py-2 text-sm">
                  <span>
                    {service?.name}
                    {service && ` · ${service.durationMinutes} min`}
                  </span>
                  <b>{fmtMoney(service?.priceCents ?? 0)}</b>
                </div>
                {addons.length > 0 && (
                  <div className="flex justify-between border-b border-dashed border-line py-2 text-sm">
                    <span>Add-ons: {addons.map((id) => detail.addons.find((a) => a._id === id)?.name).join(", ")}</span>
                    <b>
                      {fmtMoney(
                        addons.reduce((s, id) => s + (detail.addons.find((a) => a._id === id)?.priceCents ?? 0), 0),
                      )}
                    </b>
                  </div>
                )}
                <div className="flex justify-between py-2 text-sm">
                  <span>
                    📅 {date} at {time}
                  </span>
                </div>
                <div className="flex justify-between border-t border-dashed border-line py-2 font-bold">
                  <span>Total</span>
                  <b data-testid="sheet-total">{fmtMoney(total)}</b>
                </div>
                <div className="flex justify-between text-sm">
                  <span>Deposit due now (30%)</span>
                  <b className="text-coral-deep" data-testid="sheet-deposit">
                    {fmtMoney(deposit)}
                  </b>
                </div>
                <p className="mt-1 text-[11px] text-ink-faint">
                  Balance charged after your service. Deposit protected by our cancellation policy. (Demo gateway — no
                  real charge.)
                </p>
              </div>
              <button
                className="btn btn-primary btn-lg btn-block mt-4"
                disabled={busy}
                onClick={confirmBooking}
                data-testid="confirm-booking"
              >
                {busy ? "Processing…" : "Confirm & pay deposit"}
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
