// Package geo: distance math + geocoding (Nominatim/OSM, free, keyless).
package geo

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"strings"
	"time"
)

func HaversineKm(lat1, lng1, lat2, lng2 float64) float64 {
	const R = 6371.0
	rad := math.Pi / 180.0
	dLat := (lat2 - lat1) * rad
	dLng := (lng2 - lng1) * rad
	a := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Sin(dLng/2)*math.Sin(dLng/2)
	return 2 * R * math.Asin(math.Sqrt(a))
}

// TravelMinutes: straight-line distance at provider speed, min 15 min.
func TravelMinutes(distKm, speedKmh float64) int {
	if distKm <= 0 || speedKmh <= 0 {
		return 15
	}
	m := int(math.Round(distKm / speedKmh * 60.0))
	if m < 15 {
		return 15
	}
	return m
}

type GeoResult struct {
	Lat     float64 `json:"lat"`
	Lng     float64 `json:"lng"`
	Display string  `json:"display_name"`
}

// Geocode resolves an address string via Nominatim. Free tier: 1 req/s, set UA.
func Geocode(ctx context.Context, addr string) (*GeoResult, error) {
	q := url.Values{}
	q.Set("q", addr)
	q.Set("format", "json")
	q.Set("limit", "1")
	u := "https://nominatim.openstreetmap.org/search?" + q.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "GlowGo/1.0 (marketplace dev; contact: ops@glowgo.app)")
	req.Header.Set("Accept-Language", "en")
	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("geocoder status %d", resp.StatusCode)
	}
	var out []struct {
		Lat         string `json:"lat"`
		Lon         string `json:"lon"`
		DisplayName string `json:"display_name"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("address not found: %q", addr)
	}
	var lat, lng float64
	fmt.Sscanf(out[0].Lat, "%f", &lat)
	fmt.Sscanf(out[0].Lon, "%f", &lng)
	return &GeoResult{Lat: lat, Lng: lng, Display: out[0].DisplayName}, nil
}

// NormalizeCoords: parse "lat,lng" (e.g. from seed or manual pin).
func ParseCoords(s string) (lat, lng float64, ok bool) {
	parts := strings.Split(s, ",")
	if len(parts) != 2 {
		return 0, 0, false
	}
	if _, err := fmt.Sscanf(strings.TrimSpace(parts[0]), "%f", &lat); err != nil {
		return 0, 0, false
	}
	if _, err := fmt.Sscanf(strings.TrimSpace(parts[1]), "%f", &lng); err != nil {
		return 0, 0, false
	}
	return lat, lng, true
}
