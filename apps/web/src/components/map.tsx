"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// inline marker icons (avoids 404s for leaflet's default png assets)
const iconSvg =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="42" viewBox="0 0 30 42"><path d="M15 0C7 0 1 6 1 14c0 10 14 28 14 28s14-18 14-28C29 6 23 0 15 0z" fill="#e8a33d" stroke="#241a12" stroke-width="1.5"/><circle cx="15" cy="14" r="6" fill="#fbf6ee"/></svg>`,
  );
const defaultIcon = L.icon({
  iconUrl: iconSvg,
  iconSize: [30, 42],
  iconAnchor: [15, 42],
  popupAnchor: [0, -36],
});
L.Marker.prototype.options.icon = defaultIcon;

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
