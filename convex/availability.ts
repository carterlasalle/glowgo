import { v } from "convex/values";
import { query } from "./_generated/server";
import { Doc } from "./_generated/dataModel";
import { haversineKm, travelMinutes, now, hourMs } from "./helpers";

// Port of internal/sched (Go): provider-local weekly template + overrides → UTC windows.
// Times: ms epoch. dow: JS convention 0=Sun..6=Sat.

export interface Window {
  start: number; // ms epoch
  end: number;
}

export function openWindows(
  rules: Doc<"availabilityRules">[],
  overrides: Doc<"availOverrides">[],
  tz: string,
  dayStartLocal: Date, // provider-local midnight
): Window[] {
  const tzOffsetMin = tzOffsetMinutes(tz, dayStartLocal);
  const dayStart = dayStartLocal.getTime() - tzOffsetMin * 60000; // UTC ms of local midnight
  const dayEnd = dayStart + 24 * 3600_000;

  type iv = { s: number; e: number };
  const open: iv[] = [];
  for (const r of rules) {
    if (!r.active) continue;
    if (dayStartLocal.getUTCDay() !== r.dow) continue; // weekday check on the local date
    if (r.endMinute <= r.startMinute) continue;
    open.push({ s: r.startMinute, e: r.endMinute });
  }
  for (const o of overrides) {
    if (o.date !== localDateStr(dayStartLocal)) continue;
    if (o.kind === "open") {
      const s = o.startMinute ?? 0;
      const e = o.endMinute ?? 1440;
      if (e > s) open.push({ s, e });
    }
  }
  open.sort((a, b) => a.s - b.s);
  const merged: iv[] = [];
  for (const iv of open) {
    const last = merged[merged.length - 1];
    if (last && iv.s <= last.e) {
      last.e = Math.max(last.e, iv.e);
    } else {
      merged.push({ ...iv });
    }
  }

  // blocked overrides
  const blocked = new Set<number>();
  for (const o of overrides) {
    if (o.date !== localDateStr(dayStartLocal) || o.kind !== "blocked") continue;
    const s = o.startMinute ?? 0;
    const e = o.endMinute ?? 1440;
    for (let m = s; m < e; m += 5) blocked.add(m);
  }

  const out: Window[] = [];
  for (const iv of merged) {
    let anyBlocked = false;
    for (let m = iv.s; m < iv.e; m += 5) {
      if (blocked.has(m)) {
        anyBlocked = true;
        break;
      }
    }
    if (anyBlocked) continue;
    const w: Window = {
      start: dayStart + iv.s * 60000,
      end: dayStart + iv.e * 60000,
    };
    if (w.start < dayStart) w.start = dayStart;
    if (w.end > dayEnd) w.end = dayEnd;
    if (w.end > w.start) out.push(w);
  }
  return out;
}

export function tzOffsetMinutes(tz: string, date: Date): number {
  // Approximate via Intl; Convex runs in UTC so this gives the zone offset for that date.
  try {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      timeZoneName: "shortOffset",
    });
    const parts = dtf.formatToParts(date);
    const off = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
    const m = off.match(/GMT([+-])(\d{2}):?(\d{2})?/);
    if (m) {
      const sign = m[1] === "+" ? 1 : -1;
      return sign * (parseInt(m[2]) * 60 + (m[3] ? parseInt(m[3]) : 0));
    }
  } catch {
    /* unknown tz → UTC */
  }
  return 0;
}

export function localDateStr(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate(),
  ).padStart(2, "0")}`;
}

export function providerLocalDay(tz: string, instant: number): Date {
  const off = tzOffsetMinutes(tz, new Date(instant));
  const local = new Date(instant + off * 60000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

// gap between two bookings: max(buffer, travel between addresses)
export function gapBetween(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
  bufferMin: number,
  speedKmh: number,
): number {
  const d = haversineKm(aLat, aLng, bLat, bLng);
  return Math.max(bufferMin, travelMinutes(d, speedKmh));
}

export interface ExistingBooking {
  start: number;
  end: number;
  lat: number;
  lng: number;
}

// candidate [start, start+duration) vs existing; gap rule both directions
export function conflicts(
  existing: ExistingBooking[],
  candStart: number,
  durationMin: number,
  candLat: number,
  candLng: number,
  bufferMin: number,
  speedKmh: number,
): boolean {
  const candEnd = candStart + durationMin * 60000;
  for (const e of existing) {
    if (candEnd <= e.start) {
      const gap = gapBetween(candLat, candLng, e.lat, e.lng, bufferMin, speedKmh);
      if (candEnd + gap * 60000 > e.start) return true;
      continue;
    }
    if (e.end <= candStart) {
      const gap = gapBetween(e.lat, e.lng, candLat, candLng, bufferMin, speedKmh);
      if (e.end + gap * 60000 > candStart) return true;
      continue;
    }
    return true;
  }
  return false;
}

export function fitsInWindows(windows: Window[], start: number, durationMin: number): boolean {
  const end = start + durationMin * 60000;
  for (const w of windows) {
    if (start >= w.start && end <= w.end) return true;
  }
  return false;
}

// slots: 15-min grid starts for a day
export function slotsFor(
  windows: Window[],
  durationMin: number,
  bufferMin: number,
  leadMin: number,
  existing: ExistingBooking[],
  candLat: number,
  candLng: number,
  speedKmh: number,
  nowMs: number,
): number[] {
  const earliest = nowMs + leadMin * 60000;
  const out: number[] = [];
  for (const w of windows) {
    let start = Math.max(w.start, earliest);
    while (w.end - start >= durationMin * 60000) {
      if (!conflicts(existing, start, durationMin, candLat, candLng, bufferMin, speedKmh)) {
        out.push(start);
      }
      start += 15 * 60000;
    }
  }
  return out;
}
