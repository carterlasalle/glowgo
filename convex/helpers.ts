import { v } from "convex/values";
import { mutation, query, action } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";

// ─── money: integer cents, Math.round (half away from zero) ───
export const pct = (amount: number, basisPoints: number) =>
  Math.round((amount * basisPoints) / 10000);

export const processingFee = (amount: number) => pct(amount, 290) + 30;

export const roundToDollar = (c: number) => Math.round(c / 100) * 100;

export const travelFee = (distKm: number, freeKm: number, perKmRateCents: number) => {
  const extra = distKm - freeKm;
  if (extra <= 0) return 0;
  return roundToDollar(Math.round(extra * perKmRateCents));
};

export interface BookingMath {
  serviceCents: number;
  addonsCents: number;
  travelCents: number;
  depositBp: number;
  commissionBp: number;
}
export interface Breakdown {
  subtotal: number;
  total: number;
  deposit: number;
  balance: number;
  commission: number;
  processing: number;
  balanceProcessing: number;
}
export const computeBooking = (b: BookingMath): Breakdown => {
  const subtotal = b.serviceCents + b.addonsCents;
  const deposit = pct(subtotal, b.depositBp);
  const total = subtotal + b.travelCents;
  const balance = total - deposit;
  return {
    subtotal,
    total,
    deposit,
    balance,
    commission: pct(subtotal, b.commissionBp),
    processing: processingFee(deposit),
    balanceProcessing: processingFee(balance),
  };
};

// client cancel refund: >=24h full; <24h 50/50
export const clientCancelRefund = (deposit: number, hoursBefore: number) => {
  if (hoursBefore >= 24) return { clientRefund: deposit, providerComp: 0 };
  const comp = Math.floor(deposit / 2);
  return { clientRefund: deposit - comp, providerComp: comp };
};

export const fmtMoney = (cents: number) => {
  const neg = cents < 0;
  const a = Math.abs(cents);
  const s = Math.floor(a / 100).toLocaleString("en-US") + "." + String(a % 100).padStart(2, "0");
  return (neg ? "-$" : "$") + s;
};

// ─── time ───
export const now = () => Date.now();
export const hourMs = 3600_000;
export const dayMs = 24 * hourMs;

// ─── haversine ───
export const haversineKm = (lat1: number, lng1: number, lat2: number, lng2: number) => {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};

export const travelMinutes = (distKm: number, speedKmh: number) =>
  Math.max(15, Math.round((distKm / Math.max(speedKmh, 1)) * 60));

// ─── ids ───
export const newRef = () => {
  const b = new Uint8Array(3);
  crypto.getRandomValues(b);
  return "GG-" + Array.from(b, (x) => x.toString(16).toUpperCase().padStart(2, "0")).join("");
};

export const newConfirmCode = () =>
  String(Math.floor(Math.random() * 10000)).padStart(4, "0");

// ─── audit (hash-chained, S6) ───
export async function audit(
  db: any,
  actor: { _id: Id<"users">; role: string } | null,
  action: string,
  targetType: string,
  targetId: number,
  detail: string,
) {
  const prev = await db
    .query("auditLog")
    .withIndex("by_created")
    .order("desc")
    .first();
  const row = `${actor?._id ?? "system"}|${actor?.role ?? "system"}|${action}|${targetType}|${targetId}|${detail}|${now()}`;
  const hash = await sha256Hex((prev?.prevHash ?? "") + "|" + row);
  await db.insert("auditLog", {
    actorId: (actor?._id ?? "system") as any,
    actorRole: actor?.role ?? "system",
    action,
    targetType,
    targetId,
    detail,
    prevHash: hash,
    createdAt: now(),
  });
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ─── notifications ───
export async function notify(
  db: any,
  userId: Id<"users">,
  kind: string,
  title: string,
  body: string,
  link: string,
) {
  await db.insert("notifications", { userId, kind, title, body, link, createdAt: now() });
}

// ─── settings ───
export const getSetting = async (db: any, key: string, def: number): Promise<number> => {
  const s = await db.query("settings").withIndex("by_key", (q) => q.eq("key", key)).first();
  return s ? parseInt(s.value, 10) : def;
};

// ─── auth user resolution ───
// @convex-dev/auth JWTs carry `sub` = "<userId>|<sessionId>" — the fastest,
// most reliable identity path (email claims aren't in the token).
export async function getUser(ctx: any) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity?.subject) return null;
  const userId = identity.subject.split("|")[0];
  if (!userId) return null;
  try {
    return await ctx.db.get(userId);
  } catch {
    return null;
  }
}

// debug variant for the booking mutation path
export async function getUserDebug(ctx: any): Promise<{ user: any; subject: string | null }> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity?.subject) return { user: null, subject: null };
  const userId = identity.subject.split("|")[0];
  try {
    return { user: await ctx.db.get(userId), subject: identity.subject };
  } catch {
    return { user: null, subject: identity.subject };
  }
}

export const requireUser = (ctx: any): Doc<"users"> => {
  const identity = ctx.auth.getUserIdentity?.() ?? ctx.identity;
  if (!identity?.tokenIdentifier) throw new Error("Not authenticated");
  return ctx.user ?? null;
};

export const timezoneOffset = (tz: string) => tz;
