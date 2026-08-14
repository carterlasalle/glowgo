package sched

import (
	"testing"
	"time"
)

var ny, _ = time.LoadLocation("America/New_York")

func day(y int, m time.Month, d int) time.Time {
	return time.Date(y, m, d, 0, 0, 0, 0, ny)
}

func TestOpenWindowsBasic(t *testing.T) {
	rules := []Rule{{Dow: 5, StartMinute: 540, EndMinute: 1020, Active: true}} // Fri 9-17
	wins := OpenWindows(rules, nil, ny, day(2026, time.August, 14))            // Fri
	if len(wins) != 1 {
		t.Fatalf("expected 1 window, got %d", len(wins))
	}
	// 9am ET = 13:00 UTC (EDT, UTC-4)
	if wins[0].Start.UTC().Hour() != 13 {
		t.Errorf("start hour = %d, want 13", wins[0].Start.UTC().Hour())
	}
	if wins[0].End.UTC().Hour() != 21 {
		t.Errorf("end hour = %d, want 21", wins[0].End.UTC().Hour())
	}
	// Saturday: no rules → no windows
	wins2 := OpenWindows(rules, nil, ny, day(2026, time.August, 15))
	if len(wins2) != 0 {
		t.Errorf("expected 0 windows on Sat, got %d", len(wins2))
	}
}

func TestOpenWindowsOverride(t *testing.T) {
	rules := []Rule{{Dow: 5, StartMinute: 540, EndMinute: 1020, Active: true}}
	// Sat open 00:00-12:00 via override (special hours)
	s := 0
	e := 720
	ov := []Override{{Date: "2026-08-15", Kind: "open", StartMinute: &s, EndMinute: &e}}
	wins := OpenWindows(rules, ov, ny, day(2026, time.August, 15))
	if len(wins) != 1 {
		t.Fatalf("expected 1 window from override, got %d", len(wins))
	}
	if wins[0].End.UTC().Hour() != 16 { // 12pm ET = 16:00 UTC
		t.Errorf("override end = %d, want 16", wins[0].End.UTC().Hour())
	}
	// blocked override removes rule window
	bs, be := 0, 1440
	ov2 := []Override{{Date: "2026-08-14", Kind: "blocked", StartMinute: &bs, EndMinute: &be}}
	wins2 := OpenWindows(rules, ov2, ny, day(2026, time.August, 14))
	if len(wins2) != 0 {
		t.Errorf("expected 0 windows with full-day block, got %d", len(wins2))
	}
}

func TestMergeAdjacentRules(t *testing.T) {
	rules := []Rule{
		{Dow: 3, StartMinute: 540, EndMinute: 720, Active: true},  // 9-12
		{Dow: 3, StartMinute: 720, EndMinute: 1020, Active: true}, // 12-17 touching
	}
	wins := OpenWindows(rules, nil, ny, day(2026, time.August, 12)) // Wed
	if len(wins) != 1 || wins[0].End.UTC().Hour() != 21 {
		t.Errorf("touching rules should merge: %+v", wins)
	}
}

func TestConflicts(t *testing.T) {
	base := time.Date(2026, 8, 20, 14, 0, 0, 0, time.UTC) // 10:00 ET
	existing := []ExistingBooking{
		{Start: base, End: base.Add(45 * time.Minute), Lat: 33.749, Lng: -84.388},
	}
	// same spot → conflict
	if !Conflicts(existing, base, 30, 33.749, -84.388, 30, 30) {
		t.Error("identical slot should conflict")
	}
	// 45 min later (11:15) with 30min buffer: start >= end+30 ✓ no conflict
	ok := Conflicts(existing, base.Add(75*time.Minute), 30, 33.749, -84.388, 30, 30)
	if ok {
		t.Error("slot after buffer should be free")
	}
	// 30 min later (10:30): within buffer → conflict
	if !Conflicts(existing, base.Add(30*time.Minute), 30, 33.749, -84.388, 30, 30) {
		t.Error("slot inside buffer should conflict")
	}
	// far away client (30 km, travel 60min): needs start >= end + 60
	if !Conflicts(existing, base.Add(75*time.Minute), 30, 33.749+0.3, -84.388, 30, 30) {
		t.Error("far-away client needs travel gap")
	}
	if Conflicts(existing, base.Add(120*time.Minute), 30, 33.749+0.3, -84.388, 30, 30) {
		t.Error("with 2h gap even far client fits")
	}
}

func TestSlotsGrid(t *testing.T) {
	rules := []Rule{{Dow: 5, StartMinute: 540, EndMinute: 1020, Active: true}}
	wins := OpenWindows(rules, nil, ny, day(2026, time.August, 14))
	eng := &Engine{Now: func() time.Time { return time.Date(2026, 8, 13, 12, 0, 0, 0, time.UTC) }} // yesterday
	slots := eng.Slots(wins, 45, 30, 120, nil, 0, 0, 30)
	if len(slots) == 0 {
		t.Fatal("expected slots")
	}
	for _, s := range slots {
		if s.Minute()%15 != 0 {
			t.Errorf("slot not on 15-min grid: %v", s)
		}
	}
	// lead time respected: first slot >= now+2h
	if slots[0].Before(eng.clock().Add(2 * time.Hour)) {
		t.Errorf("first slot %v violates lead time", slots[0])
	}
}

func TestFitsInWindows(t *testing.T) {
	rules := []Rule{{Dow: 5, StartMinute: 540, EndMinute: 1020, Active: true}}
	wins := OpenWindows(rules, nil, ny, day(2026, time.August, 14))
	// 13:30 UTC (9:30 ET) fits 45min
	if !FitsInWindows(wins, time.Date(2026, 8, 14, 13, 30, 0, 0, time.UTC), 45) {
		t.Error("9:30 slot should fit")
	}
	// 20:45 UTC (4:45 ET) + 45min = 5:30 > 5:00 close → no
	if FitsInWindows(wins, time.Date(2026, 8, 14, 20, 45, 0, 0, time.UTC), 45) {
		t.Error("4:45pm 45min slot should not fit 5pm close")
	}
}
