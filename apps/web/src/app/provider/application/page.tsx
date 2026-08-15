"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { Card } from "@/components/ui";
import { useToast } from "@/components/toast";
import { MapPin } from "lucide-react";
import "leaflet/dist/leaflet.css";

const DEFAULT_LAT = 33.749;
const DEFAULT_LNG = -84.388;

const TZS = [
  ["America/New_York", "Eastern (New York)"],
  ["America/Chicago", "Central (Chicago)"],
  ["America/Denver", "Mountain (Denver)"],
  ["America/Los_Angeles", "Pacific (LA)"],
  ["UTC", "UTC"],
];

export default function ApplicationPage() {
  const router = useRouter();
  const toast = useToast();
  const me = useQuery(api.users.me);
  const submit = useMutation("providers:submitApplication");

  const pp = me?.providerProfile ?? null;
  const status = pp?.status ?? null;

  const [lat, setLat] = useState<number>(DEFAULT_LAT);
  const [lng, setLng] = useState<number>(DEFAULT_LNG);
  const mapRef = useRef<HTMLDivElement>(null);

  // Initialize the pin from the saved profile once it loads.
  const profileLoaded = me !== undefined;
  const didInit = useRef(false);
  useEffect(() => {
    if (!profileLoaded || didInit.current) return;
    didInit.current = true;
    if (pp && pp.baseLat && pp.baseLng) {
      setLat(pp.baseLat);
      setLng(pp.baseLng);
    }
  }, [profileLoaded, pp]);

  // Leaflet map — loaded lazily so SSR never touches it.
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    let disposed = false;
    let map: any = null;
    let marker: any = null;
    (async () => {
      const L = (await import("leaflet")).default;
      if (disposed) return;
      map = L.map(el).setView([lat, lng], 12);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "© OpenStreetMap",
      }).addTo(map);
      if (lat && lng) marker = L.marker([lat, lng]).addTo(map);
      map.on("click", (e: any) => {
        if (marker) map.removeLayer(marker);
        marker = L.marker(e.latlng).addTo(map);
        setLat(e.latlng.lat);
        setLng(e.latlng.lng);
      });
    })();
    return () => {
      disposed = true;
      if (map) map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const portfolio = String(fd.get("portfolio") ?? "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await submit({
        businessName: String(fd.get("business_name") ?? "").trim(),
        tagline: String(fd.get("tagline") ?? "").trim(),
        bio: String(fd.get("bio") ?? "").trim(),
        photoUrl: String(fd.get("photo_url") ?? "").trim(),
        portfolio,
        licenseType: String(fd.get("license_type") ?? "").trim(),
        licenseNumber: String(fd.get("license_number") ?? "").trim(),
        licenseState: String(fd.get("license_state") ?? "").trim(),
        insuranceCarrier: String(fd.get("insurance_carrier") ?? "").trim(),
        insurancePolicy: String(fd.get("insurance_policy") ?? "").trim(),
        insuranceExpiry: String(fd.get("insurance_expiry") ?? "").trim(),
        sanitationCert: String(fd.get("sanitation_cert") ?? "").trim(),
        sanitationDate: String(fd.get("sanitation_date") ?? "").trim(),
        radiusKm: Number(fd.get("radius")) || 25,
        perKmRateCents: Math.round(Number(fd.get("per_km_rate")) || 0),
        baseLat: Number(fd.get("lat")) || lat,
        baseLng: Number(fd.get("lng")) || lng,
        baseAddress: String(fd.get("base_address") ?? "").trim(),
        providerTz: String(fd.get("provider_tz") ?? "America/New_York"),
      });
      toast("Application submitted — we review within 1–2 business days ✨");
      router.refresh();
    } catch (err: any) {
      toast(err?.message ?? "Could not submit application");
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6" data-testid="app-page">
      <h1 className="text-3xl" data-testid="app-title">
        Artist application
      </h1>
      <p className="mb-4 text-sm text-ink-soft">
        Required to list your services. Reviewed within 1–2 business days.
      </p>

      {status === "pending" && (
        <div className="card mb-4 !border-transparent !bg-warn-soft" data-testid="app-status">
          <b>⏳ Application under review</b>
          <p className="mt-1 text-sm">You can update your details any time — changes go back into review.</p>
        </div>
      )}
      {status === "approved" && (
        <div className="card mb-4 !border-transparent !bg-sage-soft" data-testid="app-status">
          <b>✅ Approved — you&apos;re live!</b>{" "}
          <Link href="/provider/services" className="font-semibold text-[#3e6b41] underline">
            Set up services →
          </Link>
        </div>
      )}
      {status === "rejected" && (
        <div className="card mb-4 !border-transparent !bg-danger-soft" data-testid="app-status">
          <b className="text-danger">Application not approved</b>
          {pp?.rejectionReason && <p className="mt-1 text-sm">{pp.rejectionReason}</p>}
          <p className="mt-1 text-sm">Fix what&apos;s called out below and resubmit — we&apos;ll take another look.</p>
        </div>
      )}

      <form className="card mb-4" onSubmit={onSubmit} data-testid="app-form">
        <h2 className="font-display text-xl">Business</h2>
        <div className="mt-3">
          <div className="field">
            <label>Business name *</label>
            <input className="input" name="business_name" defaultValue={pp?.businessName ?? ""} required placeholder="e.g. Glow by Marisol" data-testid="app-business" />
          </div>
          <div className="field">
            <label>Tagline</label>
            <input className="input" name="tagline" defaultValue={pp?.tagline ?? ""} placeholder="One line clients remember" data-testid="app-tagline" />
          </div>
          <div className="field">
            <label>Bio</label>
            <textarea className="input" name="bio" rows={3} defaultValue={pp?.bio ?? ""} placeholder="Your story, your style" data-testid="app-bio" />
          </div>
          <div className="field">
            <label>Portfolio photo URLs (one per line)</label>
            <textarea className="input" name="portfolio" rows={2} defaultValue={(pp?.portfolio ?? []).join("\n")} placeholder="https://…" data-testid="app-portfolio" />
          </div>
          <div className="field">
            <label>Profile photo URL</label>
            <input className="input" name="photo_url" defaultValue={pp?.photoUrl ?? ""} placeholder="https://…" data-testid="app-photo" />
          </div>
        </div>

        <h2 className="mt-6 font-display text-xl">Credentials</h2>
        <div className="mt-3 grid gap-x-4 sm:grid-cols-2">
          <div className="field">
            <label>License / certification type</label>
            <input className="input" name="license_type" defaultValue={pp?.licenseType ?? ""} placeholder="e.g. Esthetician license" data-testid="app-lic-type" />
          </div>
          <div className="field">
            <label>License number</label>
            <input className="input" name="license_number" defaultValue={pp?.licenseNumber ?? ""} data-testid="app-lic-no" />
          </div>
          <div className="field">
            <label>Issuing state</label>
            <input className="input" name="license_state" defaultValue={pp?.licenseState ?? ""} data-testid="app-lic-state" />
          </div>
          <div className="field">
            <label>Insurance carrier</label>
            <input className="input" name="insurance_carrier" defaultValue={pp?.insuranceCarrier ?? ""} data-testid="app-ins-carrier" />
          </div>
          <div className="field">
            <label>Policy number</label>
            <input className="input" name="insurance_policy" defaultValue={pp?.insurancePolicy ?? ""} data-testid="app-ins-pol" />
          </div>
          <div className="field">
            <label>Insurance expiry</label>
            <input className="input" type="date" name="insurance_expiry" defaultValue={pp?.insuranceExpiry ?? ""} data-testid="app-ins-exp" />
          </div>
          <div className="field">
            <label>Sanitation training cert</label>
            <input className="input" name="sanitation_cert" defaultValue={pp?.sanitationCert ?? ""} placeholder="e.g. NSTPA Certified" data-testid="app-san-cert" />
          </div>
          <div className="field">
            <label>Cert date</label>
            <input className="input" type="date" name="sanitation_date" defaultValue={pp?.sanitationDate ?? ""} data-testid="app-san-date" />
          </div>
        </div>

        <h2 className="mt-6 font-display text-xl">Service area</h2>
        <div className="mt-3 grid gap-x-4 sm:grid-cols-2">
          <div className="field">
            <label>Base address</label>
            <input className="input" name="base_address" defaultValue={pp?.baseAddress ?? ""} placeholder="City or neighborhood" data-testid="app-base-addr" />
          </div>
          <div className="field">
            <label>Max travel radius (km)</label>
            <input className="input" type="number" name="radius" min={1} defaultValue={pp?.radiusKm || 25} data-testid="app-radius" />
          </div>
          <div className="field">
            <label>Rate per km beyond the free radius (¢)</label>
            <input className="input" type="number" name="per_km_rate" min={0} defaultValue={pp?.perKmRateCents || 0} data-testid="app-perkm" />
          </div>
          <div className="field">
            <label>Timezone</label>
            <select className="input" name="provider_tz" defaultValue={pp?.providerTz || "America/New_York"} data-testid="app-tz">
              {TZS.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <label className="flex items-center gap-1.5">
            <MapPin size={14} /> Pin your base on the map — tap to move it
          </label>
          <div ref={mapRef} className="h-[260px] w-full overflow-hidden rounded-2xl border border-line" data-testid="app-map" />
          <p className="hint">
            Base pin set: {lat.toFixed(4)}, {lng.toFixed(4)} — clients see this as your starting point for travel
            fees.
          </p>
          <input type="hidden" name="lat" value={lat} data-testid="app-lat" />
          <input type="hidden" name="lng" value={lng} data-testid="app-lng" />
        </div>

        <button className="btn btn-primary btn-lg btn-block mt-2" type="submit" data-testid="app-submit">
          {pp?.businessName ? "Update & resubmit" : "Submit application"}
        </button>
      </form>
    </div>
  );
}
