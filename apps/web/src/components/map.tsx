"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface ProviderPin {
  userId: string;
  businessName: string;
  lat: number;
  lng: number;
}

export default function Map({
  lat,
  lng,
  providers,
  refresh,
}: {
  lat: number;
  lng: number;
  providers: ProviderPin[];
  refresh: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!ref.current || mapRef.current) return;
    const map = L.map(ref.current).setView([lat, lng], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "© OpenStreetMap",
    }).addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([lat, lng], 12);
  }, [lat, lng]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.eachLayer((l) => {
      if (l instanceof L.Marker) map.removeLayer(l);
    });
    L.circleMarker([lat, lng], {
      radius: 8,
      color: "#ff6b4a",
      fillColor: "#ff6b4a",
      fillOpacity: 0.9,
    }).addTo(map);
    for (const p of providers) {
      const m = L.marker([p.lat, p.lng]).addTo(map);
      m.bindPopup(
        `<b>${p.businessName}</b><br><a href="/app/providers/${p.userId}">View & book →</a>`,
      );
    }
  }, [providers, lat, lng, refresh]);

  return (
    <div
      ref={ref}
      className="h-[420px] w-full overflow-hidden rounded-[20px] border border-line"
      data-testid="map"
    />
  );
}
