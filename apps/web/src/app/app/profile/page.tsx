"use client";

import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { Card, fmtTime, fmtMoney, fmtTimeShort } from "@/components/ui";
import { GlowBurst } from "@/components/ui";

const SKIN_COLORS = ["#F6E7D3", "#EBCBA8", "#DCA87F", "#C98B5F", "#B06F45", "#8F5636", "#6F4227", "#5A3420", "#4A2A1A", "#3C2114"];
const SKIN_NAMES = ["Porcelain", "Fair", "Light", "Light-Medium", "Medium", "Tan", "Deep Tan", "Rich", "Deep", "Espresso"];
const GLOW_LEVELS = ["natural", "subtle", "radiant", "bronzed", "deep"];
const TAGS = ["even color", "on time", "great prep", "professional", "long lasting", "natural look"];

export default function ProfilePage() {
  const me = useQuery(api.users.me);
  const notifications = useQuery(api.queries.myNotifications);
  const updateProfile = useMutation("social:updateClientProfile");
  const markRead = useMutation("social:markNotificationsRead");

  if (!me) return <div className="mx-auto max-w-md px-4 py-12 text-center text-ink-soft">Loading…</div>;
  const cp = me.clientProfile;
  const tone = Math.max(1, Math.min(10, Number(cp?.skinTone) || 3));

  return (
    <div className="mx-auto max-w-lg px-4 py-6" data-testid="profile-page">
      <h1 className="mb-4 text-3xl" data-testid="profile-title">
        Your profile
      </h1>
      <Card className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-plum font-bold text-[#f3e7ee]">
            {me.name?.[0]?.toUpperCase() ?? "?"}
          </div>
          <div>
            <b data-testid="profile-name">{me.name}</b>
            <div className="text-xs text-ink-soft">{me.email}</div>
          </div>
        </div>
        {cp && (
          <span className="chip chip-sage" data-testid="glowpoints">
            ☀️ GlowPoints: {fmtMoney(cp.creditCents)}
          </span>
        )}
      </Card>

      <Card className="mb-4">
        <h2 className="font-display text-xl">Your glow profile</h2>
        <form
          className="mt-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            await updateProfile({
              name: String(fd.get("name") ?? ""),
              phone: String(fd.get("phone") ?? ""),
              skinTone: String(fd.get("skin_tone") ?? "3"),
              glowLevel: String(fd.get("glow_level") ?? "natural"),
              sensitivities: String(fd.get("sensitivities") ?? ""),
              defaultAddress: String(fd.get("default_address") ?? ""),
            });
            location.reload();
          }}
          data-testid="profile-form"
        >
          <div className="field">
            <label>Full name</label>
            <input className="input" name="name" defaultValue={me.name} data-testid="pf-name" />
          </div>
          <div className="field">
            <label>Phone</label>
            <input className="input" name="phone" defaultValue={me.phone} placeholder="For your artist on service day" data-testid="pf-phone" />
          </div>
          <div className="field">
            <label>Skin tone</label>
            <div className="flex items-center gap-2">
              <input
                type="range"
                name="skin_tone"
                min={1}
                max={10}
                defaultValue={tone}
                className="grow accent-[#f2a33c]"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  const label = document.getElementById("tone-label");
                  if (label) label.textContent = SKIN_NAMES[v - 1];
                  e.currentTarget.style.accentColor = SKIN_COLORS[v - 1];
                }}
                data-testid="skin-dial"
              />
              <div className="h-10 w-10 rounded-full border-2 border-white shadow" style={{ background: SKIN_COLORS[tone - 1] }} />
            </div>
            <div className="mt-1 text-center text-sm font-semibold" id="tone-label">
              {SKIN_NAMES[tone - 1]}
            </div>
          </div>
          <div className="field">
            <label>Glow preference</label>
            <select className="input" name="glow_level" defaultValue={cp?.glowLevel ?? "natural"} data-testid="pf-glow">
              {GLOW_LEVELS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Sensitivities / allergies</label>
            <input className="input" name="sensitivities" defaultValue={cp?.sensitivities ?? ""} placeholder="e.g. sensitive skin, aloe allergy" data-testid="pf-sens" />
          </div>
          <div className="field">
            <label>Default address</label>
            <input className="input" name="default_address" defaultValue={cp?.defaultAddress ?? ""} data-testid="pf-address" />
          </div>
          <button className="btn btn-primary" type="submit" data-testid="profile-save">
            Save profile
          </button>
        </form>
        {cp?.referralCode && (
          <div className="mt-4 rounded-2xl bg-gradient-to-r from-amber/15 to-coral/10 p-4">
            <b className="text-sm">Invite a friend, glow together 💛</b>
            <p className="text-xs text-ink-soft">Share your code — when they complete their first tan, you both get $10 credit.</p>
            <div className="mt-2 flex gap-2">
              <code className="grow rounded-xl border-[1.5px] border-dashed border-line-strong bg-white px-3 py-2 text-base tracking-[2px]" data-testid="ref-code">
                {cp.referralCode}
              </code>
              <button
                className="btn btn-dark btn-sm"
                onClick={() => {
                  navigator.clipboard.writeText(cp.referralCode!);
                }}
                data-testid="copy-ref"
              >
                Copy
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl">Inbox</h2>
          <button className="btn btn-ghost btn-sm" onClick={() => markRead()}>
            Mark all read
          </button>
        </div>
        <div className="mt-3 flex flex-col gap-2">
          {notifications?.length === 0 && <p className="py-6 text-center text-sm text-ink-soft">All quiet 🔕</p>}
          {notifications?.map((n) => (
            <div key={n._id} className={`rounded-2xl p-3 ${n.readAt ? "bg-cream/50" : "border border-amber bg-warn-soft/40"}`} data-testid="notif">
              <b className="text-sm">{n.title}</b>
              <p className="text-xs text-ink-soft">{n.body}</p>
              <span className="text-[11px] text-ink-faint">{fmtTime(n.createdAt)}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
