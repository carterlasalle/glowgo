"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Card, fmtMoney } from "@/components/ui";
import { useToast } from "@/components/toast";
import { Pause, Play, Plus } from "lucide-react";

// Items the user paused in this session — providerDetail only returns active
// services/addons, so keep them visible locally so they can be resumed.
type SvcRow = {
  id: Id<"services">;
  name: string;
  description: string;
  durationMinutes: number;
  priceCents: number;
  prepGuide: string;
  paused: boolean;
};
type AddonRow = { id: Id<"addons">; name: string; priceCents: number; durationMinutes: number; paused: boolean };

export default function ServicesPage() {
  const router = useRouter();
  const toast = useToast();
  const me = useQuery(api.users.me);
  const detail = useQuery(api.queries.providerDetail, { userId: me?._id ?? ("" as any) });

  const upsertService = useMutation("providers:upsertService");
  const toggleService = useMutation("providers:toggleService");
  const upsertAddon = useMutation("providers:upsertAddon");
  const toggleAddon = useMutation("providers:toggleAddon");

  const [pausedSvcs, setPausedSvcs] = useState<SvcRow[]>([]);
  const [pausedAddons, setPausedAddons] = useState<AddonRow[]>([]);
  const svcForm = useRef<HTMLFormElement>(null);
  const addonForm = useRef<HTMLFormElement>(null);

  const pp = me?.providerProfile ?? null;
  const approved = pp?.status === "approved";
  const services = detail?.services ?? [];
  const addons = detail?.addons ?? [];
  const svcRows: SvcRow[] = [
    ...services.map((s) => ({
      id: s._id,
      name: s.name,
      description: s.description,
      durationMinutes: s.durationMinutes,
      priceCents: s.priceCents,
      prepGuide: s.prepGuide,
      paused: false,
    })),
    ...pausedSvcs,
  ];
  const addonRows: AddonRow[] = [
    ...addons.map((a) => ({
      id: a._id,
      name: a.name,
      priceCents: a.priceCents,
      durationMinutes: a.durationMinutes,
      paused: false,
    })),
    ...pausedAddons,
  ];

  async function addService(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await upsertService({
        name: String(fd.get("name") ?? "").trim(),
        description: String(fd.get("description") ?? "").trim(),
        durationMinutes: Number(fd.get("duration")) || 45,
        priceCents: Math.round((Number(fd.get("price")) || 0) * 100),
        prepGuide: String(fd.get("prep") ?? "").trim(),
      });
      toast("Service added — clients can now book it");
      svcForm.current?.reset();
      router.refresh();
    } catch (err: any) {
      toast(err?.message ?? "Could not add service");
    }
  }

  async function toggleSvc(s: SvcRow) {
    try {
      await toggleService({ serviceId: s.id });
      const idx = pausedSvcs.findIndex((x) => x.id === s.id);
      if (idx >= 0) {
        setPausedSvcs((p) => p.filter((x) => x.id !== s.id));
        toast("Service resumed");
      } else {
        setPausedSvcs((p) => [...p, s]);
        toast("Service paused — hidden from clients");
      }
    } catch (err: any) {
      toast(err?.message ?? "Could not toggle service");
    }
  }

  async function addAddon(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await upsertAddon({
        name: String(fd.get("name") ?? "").trim(),
        priceCents: Math.round((Number(fd.get("price")) || 0) * 100),
        durationMinutes: Number(fd.get("duration")) || 5,
      });
      toast("Add-on added");
      addonForm.current?.reset();
      router.refresh();
    } catch (err: any) {
      toast(err?.message ?? "Could not add add-on");
    }
  }

  async function toggleAddonItem(a: AddonRow) {
    try {
      await toggleAddon({ addonId: a.id });
      const idx = pausedAddons.findIndex((x) => x.id === a.id);
      if (idx >= 0) {
        setPausedAddons((p) => p.filter((x) => x.id !== a.id));
        toast("Add-on resumed");
      } else {
        setPausedAddons((p) => [...p, a]);
        toast("Add-on paused");
      }
    } catch (err: any) {
      toast(err?.message ?? "Could not toggle add-on");
    }
  }

  const pausedId = (id: Id<"services">) => pausedSvcs.some((x) => x.id === id);
  return (
    <div className="mx-auto max-w-2xl px-4 py-6" data-testid="svc-page">
      <h1 className="text-3xl" data-testid="svc-title">
        Services & add-ons
      </h1>
      {!approved ? (
        <div className="card mb-4 mt-4 !border-transparent !bg-warn-soft" data-testid="svc-notice">
          <b>⏳ Not live yet</b>
          <p className="mt-1 text-sm">
            You can set everything up now — services go on your public listing once your application is approved.
          </p>
        </div>
      ) : (
        <p className="mb-4 mt-1 text-sm text-ink-soft">
          What clients see on your listing. Pause anything while you&apos;re booked up.
        </p>
      )}

      <Card className="mb-4">
        <h2 className="font-display text-xl">Services</h2>
        <div className="mt-2 flex flex-col">
          {detail === undefined && <div className="h-16 animate-pulse rounded-2xl bg-cream" />}
          {detail !== undefined && svcRows.length === 0 && (
            <p className="py-4 text-center text-sm text-ink-soft" data-testid="svc-empty">
              🧴 No services yet — add your first one below.
            </p>
          )}
          {svcRows.map((s) => {
            const isPaused = pausedId(s.id);
            return (
              <div
                key={s.id}
                className="flex items-center justify-between gap-3 border-b border-dashed border-line py-3 last:border-0"
                data-testid="service-row"
              >
                <div className="min-w-0">
                  <b className="text-sm">
                    {s.name} {isPaused && <span className="badge">paused</span>}
                  </b>
                  <div className="truncate text-[13px] text-ink-soft">
                    {s.durationMinutes} min · {s.description || "—"}
                  </div>
                  {s.prepGuide && <div className="text-[11px] text-ink-faint">🧴 prep: {s.prepGuide}</div>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <b>{fmtMoney(s.priceCents)}</b>
                  <button className="btn btn-ghost btn-sm" onClick={() => toggleSvc(s)} data-testid="svc-toggle">
                    {isPaused ? (
                      <>
                        <Play size={13} /> Resume
                      </>
                    ) : (
                      <>
                        <Pause size={13} /> Pause
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <form ref={svcForm} className="mt-4 grid gap-x-4 sm:grid-cols-2" onSubmit={addService} data-testid="service-form">
          <div className="field">
            <label>Name</label>
            <input className="input" name="name" placeholder="Signature Glow" required data-testid="svc-name" />
          </div>
          <div className="field">
            <label>Description</label>
            <input className="input" name="description" placeholder="What's included" data-testid="svc-desc" />
          </div>
          <div className="field">
            <label>Duration (min)</label>
            <input className="input" type="number" name="duration" min={15} step={15} defaultValue={45} data-testid="svc-dur" />
          </div>
          <div className="field">
            <label>Price ($)</label>
            <input className="input" type="number" name="price" min={1} step={1} placeholder="65" required data-testid="svc-price" />
          </div>
          <div className="field sm:col-span-2">
            <label>Prep guide — what clients should do before you arrive</label>
            <textarea
              className="input"
              name="prep"
              rows={2}
              placeholder="e.g. Shower 4–6h before, no lotions or perfume, wear loose dark clothing"
              data-testid="svc-prep"
            />
          </div>
          <button className="btn btn-primary btn-sm sm:col-span-2 sm:justify-self-start" type="submit" data-testid="svc-add">
            <Plus size={15} /> Add service
          </button>
        </form>
      </Card>

      <Card>
        <h2 className="font-display text-xl">Add-ons</h2>
        <div className="mt-2 flex flex-col">
          {addonRows.length === 0 && (
            <p className="py-3 text-center text-sm text-ink-soft">No add-ons yet — up-sells like bronzer boosts.</p>
          )}
          {addonRows.map((a) => {
            const isPaused = pausedAddons.some((x) => x.id === a.id);
            return (
              <div
                key={a.id}
                className="flex items-center justify-between gap-3 border-b border-dashed border-line py-2.5 last:border-0"
                data-testid="addon-row"
              >
                <span className="text-sm">
                  <b>{a.name}</b>{" "}
                  <span className="text-ink-soft">
                    ({a.durationMinutes} min · +{fmtMoney(a.priceCents)})
                  </span>
                  {isPaused && <span className="badge ml-1">paused</span>}
                </span>
                <button className="btn btn-ghost btn-sm" onClick={() => toggleAddonItem(a)} data-testid="addon-toggle">
                  {isPaused ? "Resume" : "Pause"}
                </button>
              </div>
            );
          })}
        </div>

        <form ref={addonForm} className="mt-4 grid gap-x-4 sm:grid-cols-2" onSubmit={addAddon} data-testid="addon-form">
          <div className="field">
            <label>Name</label>
            <input className="input" name="name" placeholder="Caramel Bronzer" required data-testid="addon-name" />
          </div>
          <div className="field">
            <label>Price ($)</label>
            <input className="input" type="number" name="price" min={1} step={1} placeholder="20" required data-testid="addon-price" />
          </div>
          <div className="field">
            <label>Duration (min)</label>
            <input className="input" type="number" name="duration" min={0} defaultValue={5} data-testid="addon-dur" />
          </div>
          <button className="btn btn-dark btn-sm self-end" type="submit" data-testid="addon-add">
            <Plus size={15} /> Add add-on
          </button>
        </form>
      </Card>
    </div>
  );
}
