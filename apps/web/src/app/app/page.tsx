"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { Card, Stars, fmtTime, fmtMoney } from "@/components/ui";
import { LocateFixed, Search } from "lucide-react";
import { motion } from "motion/react";
import dynamic from "next/dynamic";

const Map = dynamic(() => import("@/components/map"), { ssr: false, loading: () => <div className="h-[420px] w-full animate-pulse bg-cream" /> });

export default function HomePage() {
  const [lat, setLat] = useState(33.749);
  const [lng, setLng] = useState(-84.388);
  const [located, setLocated] = useState(false);
  const [filters, setFilters] = useState({ radius: "25", rating: "", price: "", service: "" });
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (navigator.geolocation && !located) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLat(pos.coords.latitude);
          setLng(pos.coords.longitude);
          setLocated(true);
        },
        () => setLocated(true),
        { timeout: 4000 },
      );
    }
  }, [located]);

  const providers = useQuery(api.queries.searchProviders, {
    lat,
    lng,
    radiusKm: Number(filters.radius) || 25,
    minRating: filters.rating ? Number(filters.rating) : undefined,
    maxPriceCents: filters.price ? Math.round(Number(filters.price) * 100) : undefined,
    service: filters.service || undefined,
  });

  const pins = (providers ?? []).map((p) => ({
    userId: p.userId,
    businessName: p.businessName,
    lat: p.lat,
    lng: p.lng,
  }));

  return (
    <div className="mx-auto max-w-6xl px-4 py-6" data-testid="client-home">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl">Find your glow</h1>
          <p className="text-sm text-ink-soft">Certified artists near you, ready when you are.</p>
        </div>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => {
            if (navigator.geolocation) {
              navigator.geolocation.getCurrentPosition((pos) => {
                setLat(pos.coords.latitude);
                setLng(pos.coords.longitude);
                setLocated(true);
                setRefresh((n) => n + 1);
              });
            }
          }}
          data-testid="locate-btn"
        >
          <LocateFixed size={15} /> Use my location
        </button>
      </div>

      <div className="mb-4 flex flex-wrap gap-2" data-testid="filter-bar">
        <input
          className="input !w-52"
          placeholder="Service (e.g. express tan)"
          value={filters.service}
          onChange={(e) => setFilters({ ...filters, service: e.target.value })}
          data-testid="f-service"
        />
        <select className="input !w-auto" value={filters.radius} onChange={(e) => setFilters({ ...filters, radius: e.target.value })} data-testid="f-radius">
          <option value="10">Within 10 km</option>
          <option value="25">Within 25 km</option>
          <option value="50">Within 50 km</option>
          <option value="80">Within 80 km</option>
        </select>
        <select className="input !w-auto" value={filters.rating} onChange={(e) => setFilters({ ...filters, rating: e.target.value })} data-testid="f-rating">
          <option value="">Any rating</option>
          <option value="4">4★+</option>
          <option value="3.5">3.5★+</option>
        </select>
        <select className="input !w-auto" value={filters.price} onChange={(e) => setFilters({ ...filters, price: e.target.value })} data-testid="f-price">
          <option value="">Any price</option>
          <option value="50">Under $50</option>
          <option value="80">Under $80</option>
          <option value="120">Under $120</option>
        </select>
        <button className="btn btn-dark btn-sm" onClick={() => setRefresh((n) => n + 1)} data-testid="search-btn">
          <Search size={15} /> Search
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Map lat={lat} lng={lng} providers={pins} refresh={refresh} />
        <div className="flex flex-col gap-3" data-testid="results">
          {providers === undefined && (
            <>
              <div className="h-28 animate-pulse rounded-[20px] bg-cream" />
              <div className="h-28 animate-pulse rounded-[20px] bg-cream" />
              <div className="h-28 animate-pulse rounded-[20px] bg-cream" />
            </>
          )}
          {providers !== undefined && providers.length === 0 && (
            <div className="py-12 text-center text-ink-soft" data-testid="no-providers">
              <div className="mb-2 text-4xl">🌙</div>
              <b className="text-ink">No artists found nearby</b>
              <p className="text-sm">Try widening your search radius or a different service.</p>
            </div>
          )}
          {providers?.map((p) => (
            <motion.div key={p.providerId} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <Link href={`/app/providers/${p.userId}`} className="card card-hover flex gap-4" data-testid="provider-card">
                {p.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.photoUrl} alt="" className="h-20 w-20 shrink-0 rounded-2xl object-cover" />
                ) : (
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-cream text-2xl">☀️</div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-display text-lg font-semibold">{p.businessName}</span>
                    <span className="font-bold" data-testid="price-from">
                      from {fmtMoney(p.priceFrom)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[13px] text-ink-soft">
                    <Stars rating={p.avgRating} />
                    <span>
                      {p.avgRating.toFixed(1)} ({p.ratingCount})
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
                    <span>📍 {p.distanceKm.toFixed(1)} km away</span>
                    {p.verified && <span className="badge">✓ Licensed & Insured</span>}
                    {p.nextSlot && (
                      <span className="font-semibold text-sage" data-testid="next-slot">
                        Next: {fmtTime(p.nextSlot)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-ink-soft">{p.tagline}</p>
                </div>
              </Link>
            </motion.div>
          ))}
        </div>
      </div>
    </div>
  );
}
