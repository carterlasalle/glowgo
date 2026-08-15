"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { Card } from "@/components/ui";
import { useToast } from "@/components/toast";
import { ExternalLink } from "lucide-react";

export default function ProviderProfilePage() {
  const router = useRouter();
  const toast = useToast();
  const me = useQuery(api.users.me);
  const updateProfile = useMutation("providers:updateProviderProfile");

  const pp = me?.providerProfile ?? null;

  async function savePublic(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await updateProfile({
        businessName: String(fd.get("business_name") ?? "").trim(),
        tagline: String(fd.get("tagline") ?? "").trim(),
        bio: String(fd.get("bio") ?? "").trim(),
        photoUrl: String(fd.get("photo_url") ?? "").trim(),
        bufferMinutes: Number(fd.get("buffer_minutes")) || 30,
        payoutBank: String(fd.get("payout_bank") ?? "").trim(),
        freeRadiusKm: Number(fd.get("free_radius")) || 5,
        perKmRateCents: Math.round(Number(fd.get("per_km_rate")) || 0),
      });
      toast("Profile saved ✨");
      router.refresh();
    } catch (err: any) {
      toast(err?.message ?? "Could not save profile");
    }
  }

  if (!me) {
    return <div className="mx-auto max-w-xl px-4 py-12 text-center text-ink-soft">Loading…</div>;
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-6" data-testid="pp-page">
      <h1 className="mb-4 text-3xl" data-testid="pp-title">
        Artist profile
      </h1>

      <Card className="mb-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl">Public profile</h2>
          <Link href={`/app/providers/${me._id}`} target="_blank" className="btn btn-ghost btn-sm" data-testid="pp-view">
            View as client <ExternalLink size={13} />
          </Link>
        </div>
        <form onSubmit={savePublic} data-testid="pp-form">
          <div className="field">
            <label>Business name</label>
            <input className="input" name="business_name" defaultValue={pp?.businessName ?? ""} data-testid="pp-business" />
          </div>
          <div className="field">
            <label>Tagline</label>
            <input className="input" name="tagline" defaultValue={pp?.tagline ?? ""} placeholder="One line clients remember" data-testid="pp-tagline" />
          </div>
          <div className="field">
            <label>Bio</label>
            <textarea className="input" name="bio" rows={4} defaultValue={pp?.bio ?? ""} data-testid="pp-bio" />
          </div>
          <div className="field">
            <label>Profile photo URL</label>
            <input className="input" name="photo_url" defaultValue={pp?.photoUrl ?? ""} placeholder="https://…" data-testid="pp-photo" />
          </div>
          <button className="btn btn-primary" type="submit" data-testid="pp-save">
            Save profile
          </button>
        </form>
      </Card>

      <Card>
        <h2 className="font-display text-xl">Business settings</h2>
        <form className="mt-3" onSubmit={savePublic} data-testid="pp-biz-form">
          <div className="grid gap-x-4 sm:grid-cols-2">
            <div className="field">
              <label>Buffer between bookings (min)</label>
              <input className="input" type="number" name="buffer_minutes" min={0} step={5} defaultValue={pp?.bufferMinutes ?? 30} data-testid="pp-buffer" />
            </div>
            <div className="field">
              <label>Payout bank (last 4)</label>
              <input className="input" name="payout_bank" defaultValue={pp?.payoutBank ?? ""} placeholder="•••• 4242" data-testid="pp-bank" />
            </div>
            <div className="field">
              <label>Free travel radius (km)</label>
              <input className="input" type="number" name="free_radius" min={0} defaultValue={pp?.freeRadiusKm ?? 5} data-testid="pp-free-radius" />
            </div>
            <div className="field">
              <label>Rate per km beyond the free radius (¢)</label>
              <input className="input" type="number" name="per_km_rate" min={0} defaultValue={pp?.perKmRateCents ?? 0} data-testid="pp-perkm" />
            </div>
          </div>
          <button className="btn btn-dark" type="submit" data-testid="pp-biz-save">
            Save settings
          </button>
        </form>
        <p className="mt-3 text-[11px] text-ink-faint">
          Your listing shows {pp?.verifiedAt ? "“Licensed & Insured” ✓" : "verification pending"}, a{" "}
          {Math.round(pp?.radiusKm ?? 25)} km radius, and travel billed beyond {pp?.freeRadiusKm ?? 5} km at{" "}
          {pp?.perKmRateCents ?? 0}¢/km.
        </p>
      </Card>
    </div>
  );
}
