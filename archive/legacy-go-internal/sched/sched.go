// Package sched: provider availability engine. All instants UTC; day-of-week
// and minute-of-day are interpreted in the PROVIDER's timezone (provider_tz).
// Deliberately store-independent (no imports of store) to avoid cycles.
package sched

import (
	"sort"
	"time"

	"glowgo/internal/geo"
)

const GridMinutes = 15

type Window struct {
	Start time.Time
	End   time.Time
}

type iv struct{ s, e int }

// Rule: one day-of-week availability window (minutes since local midnight).
type Rule struct {
	Dow         int
	StartMinute int
	EndMinute   int
	Active      bool
}

// Override: a specific date (YYYY-MM-DD) forced open or blocked.
type Override struct {
	Date        string
	Kind        string // open | blocked
	StartMinute *int
	EndMinute   *int
}

// ExistingBooking: minimal view used for conflict checks.
type ExistingBooking struct {
	Start time.Time
	End   time.Time
	Lat   float64
	Lng   float64
}

type Engine struct {
	Now func() time.Time
}

func (e *Engine) clock() time.Time {
	if e.Now != nil {
		return e.Now()
	}
	return time.Now().UTC()
}

func ProviderLoc(tz string) *time.Location {
	if tz == "" {
		return time.UTC
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		return time.UTC
	}
	return loc
}

// OpenWindows computes open windows for one provider-local day (UTC instants).
func OpenWindows(rules []Rule, overrides []Override, loc *time.Location, day time.Time) []Window {
	dayStart := time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, loc)
	dayEnd := dayStart.Add(24 * time.Hour)

	var open []iv
	for _, r := range rules {
		if !r.Active {
			continue
		}
		if int(day.Weekday()) != r.Dow {
			continue
		}
		if r.EndMinute <= r.StartMinute {
			continue
		}
		open = append(open, iv{r.StartMinute, r.EndMinute})
	}
	for _, o := range overrides {
		if o.Date != day.Format("2006-01-02") {
			continue
		}
		if o.Kind == "open" {
			s, e := 0, 1440
			if o.StartMinute != nil {
				s = *o.StartMinute
			}
			if o.EndMinute != nil {
				e = *o.EndMinute
			}
			if e > s {
				open = append(open, iv{s, e})
			}
		}
	}
	open = mergeIntervals(open)

	blocked := map[int]bool{}
	for _, o := range overrides {
		if o.Date != day.Format("2006-01-02") || o.Kind != "blocked" {
			continue
		}
		s, e := 0, 1440
		if o.StartMinute != nil {
			s = *o.StartMinute
		}
		if o.EndMinute != nil {
			e = *o.EndMinute
		}
		for m := s; m < e; m++ {
			blocked[m] = true
		}
	}
	var out []Window
	for _, v := range open {
		if blockedDay(v.s, v.e, blocked) {
			continue
		}
		w := Window{Start: dayStart.Add(time.Duration(v.s) * time.Minute), End: dayStart.Add(time.Duration(v.e) * time.Minute)}
		if w.Start.Before(dayStart) {
			w.Start = dayStart
		}
		if w.End.After(dayEnd) {
			w.End = dayEnd
		}
		if w.End.After(w.Start) {
			out = append(out, w)
		}
	}
	return out
}

func blockedDay(s, e int, blocked map[int]bool) bool {
	for m := s; m < e; m += 5 {
		if blocked[m] {
			return true
		}
	}
	return false
}

func mergeIntervals(in []iv) []iv {
	if len(in) == 0 {
		return nil
	}
	sort.Slice(in, func(i, j int) bool { return in[i].s < in[j].s })
	out := []iv{in[0]}
	for _, v := range in[1:] {
		last := &out[len(out)-1]
		if v.s <= last.e {
			if v.e > last.e {
				last.e = v.e
			}
		} else {
			out = append(out, v)
		}
	}
	return out
}

// GapBetween: minutes required between two bookings (max of buffer and travel).
func GapBetween(aLat, aLng, bLat, bLng float64, bufferMin int, speedKmh float64) int {
	dist := geo.HaversineKm(aLat, aLng, bLat, bLng)
	t := geo.TravelMinutes(dist, speedKmh)
	if t < bufferMin {
		return bufferMin
	}
	return t
}

// Conflicts: candidate [start, start+duration) vs existing bookings.
// Gap rule: cand.start >= E.end + gap(E.addr, cand.addr) AND E.start >= cand.end + gap(cand.addr, E.addr).
func Conflicts(existing []ExistingBooking, candStart time.Time, durationMin int, candLat, candLng float64, bufferMin int, speedKmh float64) bool {
	candEnd := candStart.Add(time.Duration(durationMin) * time.Minute)
	for _, e := range existing {
		if !candEnd.After(e.Start) { // candidate entirely before existing
			gap := GapBetween(candLat, candLng, e.Lat, e.Lng, bufferMin, speedKmh)
			if candEnd.Add(time.Duration(gap)*time.Minute).After(e.Start) {
				return true
			}
			continue
		}
		if !e.End.After(candStart) { // candidate entirely after existing
			gap := GapBetween(e.Lat, e.Lng, candLat, candLng, bufferMin, speedKmh)
			if e.End.Add(time.Duration(gap)*time.Minute).After(candStart) {
				return true
			}
			continue
		}
		return true // raw overlap
	}
	return false
}

// Slots returns valid slot starts (15-min grid) for a duration on a day.
func (e *Engine) Slots(windows []Window, durationMin, bufferMin, leadMin int, existing []ExistingBooking, candLat, candLng float64, speedKmh float64) []time.Time {
	now := e.clock()
	earliest := now.Add(time.Duration(leadMin) * time.Minute)
	var out []time.Time
	for _, w := range windows {
		start := w.Start
		if start.Before(earliest) {
			start = earliest
		}
		for {
			rem := int(w.End.Sub(start).Minutes())
			if rem < durationMin {
				break
			}
			if Conflicts(existing, start, durationMin, candLat, candLng, bufferMin, speedKmh) {
				start = start.Add(time.Duration(GridMinutes) * time.Minute)
				continue
			}
			out = append(out, start)
			start = start.Add(time.Duration(GridMinutes) * time.Minute)
		}
	}
	return out
}

// FitsInWindows: is [start, start+duration) inside an open window?
func FitsInWindows(windows []Window, start time.Time, durationMin int) bool {
	end := start.Add(time.Duration(durationMin) * time.Minute)
	for _, w := range windows {
		if (start.Equal(w.Start) || start.After(w.Start)) && (end.Equal(w.End) || end.Before(w.End)) {
			return true
		}
	}
	return false
}
