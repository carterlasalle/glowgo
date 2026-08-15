"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { Card } from "@/components/ui";
import { useToast } from "@/components/toast";
import { CalendarOff, CalendarPlus } from "lucide-react";

const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type DayState = { open: boolean; start: string; end: string };
const defaultDays = (): DayState[] =>
  DOW.map(() => ({ open: false, start: "09:00", end: "17:00" }));

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

type LocalOverride = {
  key: string;
  date: string;
  kind: "open" | "blocked";
  start?: string;
  end?: string;
};

export default function SchedulePage() {
  const router = useRouter();
  const toast = useToast();
  const me = useQuery(api.users.me);
  const setWeeklyRule = useMutation("providers:setWeeklyRule");
  const removeWeeklyRule = useMutation("providers:removeWeeklyRule");
  const setOverride = useMutation("providers:setOverride");

  const [days, setDays] = useState<DayState[]>(defaultDays);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState<LocalOverride[]>([]);
  const [ovDate, setOvDate] = useState("");
  const [ovKind, setOvKind] = useState<"blocked" | "open">("blocked");
  const [ovStart, setOvStart] = useState("09:00");
  const [ovEnd, setOvEnd] = useState("17:00");

  const pp = me?.providerProfile ?? null;

  async function saveWeekly() {
    setSaving(true);
    try {
      for (let dow = 0; dow < 7; dow++) {
        const d = days[dow];
        if (d.open) {
          await setWeeklyRule({ dow, startMinute: toMin(d.start), endMinute: toMin(d.end) });
        } else {
          await removeWeeklyRule({ dow });
        }
      }
      toast("Weekly hours saved — clients see open slots right away");
      router.refresh();
    } catch (err: any) {
      toast(err?.message ?? "Could not save schedule");
    } finally {
      setSaving(false);
    }
  }

  async function addOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!ovDate) return;
    try {
      await setOverride({
        date: ovDate,
        kind: ovKind,
        startMinute: ovKind === "open" ? toMin(ovStart) : undefined,
        endMinute: ovKind === "open" ? toMin(ovEnd) : undefined,
      });
      setAdded((a) => [
        ...a,
        {
          key: `${ovDate}-${ovKind}-${Date.now()}`,
          date: ovDate,
          kind: ovKind,
          start: ovKind === "open" ? ovStart : undefined,
          end: ovKind === "open" ? ovEnd : undefined,
        },
      ]);
      setOvDate("");
      setOvKind("blocked");
      toast(ovKind === "blocked" ? "Day blocked — you're off that day" : "Special hours added");
    } catch (err: any) {
      toast(err?.message ?? "Could not add day-off");
    }
  }

  // Remove an override added in this session. The Convex API has no query for
  // existing overrides, so the list tracks this session's additions only.
  async function removeLocalOverride(o: LocalOverride) {
    setAdded((a) => a.filter((x) => x.key !== o.key));
    toast("Removed from this list");
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6" data-testid="sched-page">
      <h1 className="text-3xl" data-testid="sched-title">
        Schedule
      </h1>
      <p className="mb-4 text-sm text-ink-soft">
        Your weekly hours in {pp?.providerTz || "your timezone"}. A {pp?.bufferMinutes || 30}-min buffer stays free
        between bookings for travel & setup.
      </p>

      <Card className="mb-4">
        <h2 className="font-display text-xl">Weekly hours</h2>
        <p className="mt-1 text-sm text-ink-soft">Tick the days you work, set your hours, and save.</p>
        <div className="mt-3 flex flex-col" data-testid="weekly-form">
          {DOW.map((name, dow) => {
            const d = days[dow];
            return (
              <div
                key={name}
                className="flex flex-wrap items-center gap-3 border-b border-dashed border-line py-2.5 last:border-0"
                data-testid={`sched-day-${dow}`}
              >
                <label className="flex w-32 cursor-pointer items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={d.open}
                    onChange={(e) =>
                      setDays((ds) => ds.map((x, i) => (i === dow ? { ...x, open: e.target.checked } : x)))
                    }
                    className="h-4 w-4 accent-[#f2a33c]"
                    data-testid={`open-${dow}`}
                  />
                  {name}
                </label>
                {d.open ? (
                  <>
                    <input
                      type="time"
                      value={d.start}
                      onChange={(e) =>
                        setDays((ds) => ds.map((x, i) => (i === dow ? { ...x, start: e.target.value } : x)))
                      }
                      className="input !w-32 !px-2.5 !py-1.5"
                      data-testid={`start-${dow}`}
                    />
                    <span className="text-ink-faint">→</span>
                    <input
                      type="time"
                      value={d.end}
                      onChange={(e) =>
                        setDays((ds) => ds.map((x, i) => (i === dow ? { ...x, end: e.target.value } : x)))
                      }
                      className="input !w-32 !px-2.5 !py-1.5"
                      data-testid={`end-${dow}`}
                    />
                    <span className="pill pill-ok" data-testid={`open-pill-${dow}`}>
                      Open
                    </span>
                  </>
                ) : (
                  <span className="text-xs font-medium text-ink-faint" data-testid={`closed-${dow}`}>
                    Closed
                  </span>
                )}
              </div>
            );
          })}
          <button className="btn btn-primary mt-4" onClick={saveWeekly} disabled={saving} data-testid="sched-save">
            {saving ? "Saving…" : "Save weekly hours"}
          </button>
        </div>
      </Card>

      <Card className="mb-4">
        <div className="flex items-center gap-2">
          <CalendarOff size={16} className="text-danger" />
          <h2 className="font-display text-xl">Day offs & special hours</h2>
        </div>
        <p className="mt-1 text-sm text-ink-soft">
          Block a day when you&apos;re away, or open special hours on a day you&apos;d normally be closed.
        </p>
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={addOverride} data-testid="override-form">
          <div className="field !mb-0">
            <label>Date</label>
            <input
              className="input !w-44"
              type="date"
              value={ovDate}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setOvDate(e.target.value)}
              required
              data-testid="ov-date"
            />
          </div>
          <div className="field !mb-0">
            <label>Type</label>
            <select
              className="input !w-auto"
              value={ovKind}
              onChange={(e) => setOvKind(e.target.value as "blocked" | "open")}
              data-testid="ov-kind"
            >
              <option value="blocked">Blocked (day off)</option>
              <option value="open">Open (special hours)</option>
            </select>
          </div>
          {ovKind === "open" && (
            <>
              <div className="field !mb-0">
                <label>From</label>
                <input className="input !w-32" type="time" value={ovStart} onChange={(e) => setOvStart(e.target.value)} data-testid="ov-start" />
              </div>
              <div className="field !mb-0">
                <label>To</label>
                <input className="input !w-32" type="time" value={ovEnd} onChange={(e) => setOvEnd(e.target.value)} data-testid="ov-end" />
              </div>
            </>
          )}
          <button className="btn btn-dark btn-sm" type="submit" data-testid="ov-add">
            <CalendarPlus size={15} /> Add
          </button>
        </form>

        {added.length > 0 && (
          <div className="mt-4" data-testid="override-list">
            <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-faint">
              <CalendarPlus size={13} /> Added this session
            </div>
            <div className="flex flex-col">
              {added.map((o) => (
                <div
                  key={o.key}
                  className="flex items-center justify-between border-b border-dashed border-line py-2 text-sm last:border-0"
                  data-testid="override-row"
                >
                  <span>
                    {o.date} —{" "}
                    <span className={`pill ${o.kind === "blocked" ? "pill-danger" : "pill-ok"}`}>
                      {o.kind === "blocked" ? "Day off" : "Special hours"}
                    </span>
                    {o.kind === "open" && o.start && o.end && (
                      <span className="ml-1 text-ink-soft">
                        {o.start}–{o.end}
                      </span>
                    )}
                  </span>
                  <button className="btn btn-ghost btn-sm" onClick={() => removeLocalOverride(o)} data-testid="ov-remove">
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-ink-faint">
              Overrides apply immediately on your live schedule. The API exposes no way to list them back, so this
              list tracks what you&apos;ve added while this page is open.
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}
