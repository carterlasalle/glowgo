package main

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"math/rand"
	"os"
	"strings"
	"time"

	"glowgo/internal/app"
	"glowgo/internal/auth"
	"glowgo/internal/config"
	"glowgo/internal/pay"
	"glowgo/internal/store"
)

// runSeed: deterministic demo data for a launch city (Atlanta) so the app,
// admin views, and E2E suite have something real to work with.
func runSeed(cfg *config.Config) {
	if len(os.Args) > 2 && os.Args[2] == "--reset" {
		_ = os.Remove(cfg.DBPath)
	}
	db, err := store.Open(cfg.DBPath)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	st := store.New(db)

	// wipe demo data for idempotent re-seed (keep admins)
	for _, t := range []string{"payouts", "reviews", "messages", "notifications", "payments", "ledger_entries",
		"bookings", "favorites", "referrals", "disputes", "reports", "audit_log", "avail_overrides", "availability_rules",
		"addons", "services", "provider_profiles", "client_profiles", "sessions"} {
		_, _ = db.Exec("DELETE FROM " + t)
	}
	_, _ = db.Exec(`DELETE FROM users WHERE role != 'admin'`)

	now := store.Now()
	atl := [][2]float64{
		{33.7490, -84.3880}, {33.7705, -84.3867}, {33.7866, -84.3839}, {33.7965, -84.3937},
		{33.7556, -84.4018}, {33.7825, -84.4129}, {33.7381, -84.3908}, {33.8154, -84.4071},
		{33.7483, -84.3518}, {33.8500, -84.3735}, {33.7075, -84.3900}, {33.8704, -84.3679},
	}

	providerSeed := []struct {
		name, biz, tagline, bio string
		radius                  float64
		perKm                   int64
		days                    []int
		openH, closeH           int
		photo                   string
	}{
		{"Dana Reyes", "Golden Hour by Dana", "Certified DHA artist · 8 yrs", "Former studio lead. I bring the tent, the gun, and the playlist.", 30, 200, []int{1, 2, 3, 4, 5}, 9, 17, "https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=200&q=60"},
		{"Monique Carter", "Bronze Bar ATL", "Sunless, not clueless", "Specializing in bridal parties and event glows across the metro.", 40, 250, []int{2, 3, 4, 5, 6}, 8, 18, "https://images.unsplash.com/photo-1487412720507-e7ab37603c6f?w=200&q=60"},
		{"Sofia Nguyen", "Sunkissed Mobile", "Bali-style glow, Atlanta delivery", "Organic DHA, tailored to your undertone. Ask about express tans.", 25, 300, []int{1, 3, 5, 6, 0}, 10, 16, "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=200&q=60"},
		{"Priya Sharma", "Glow Theory", "Your skin, my canvas", "Medical-grade solutions for sensitive skin. Hypoallergenic line.", 35, 350, []int{2, 4, 5, 6}, 9, 15, "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=200&q=60"},
		{"Tasha Williams", "Tasha's Tan Truck", "Come to you, leave glowing", "Fully equipped van setup. Same-day bookings when possible.", 45, 150, []int{1, 2, 3, 4, 5, 6}, 8, 19, "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&q=60"},
		{"Elena Petrova", "Velvet Skin Co", "Flawless finish, every time", "Bridal specialist. I prep, protect, and perfect.", 30, 275, []int{3, 4, 5, 0}, 9, 17, "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&q=60"},
		{"Jordan Blake", "Blake Beauty Bar", "Tan without the oomph", "Gentle formulas for first-timers and porcelain skin.", 20, 400, []int{1, 2, 4, 6}, 11, 18, "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=200&q=60"},
		{"Carmen Diaz", "Carmen Glow", "Spray tan + skincare", "Two-step tanning with barrier protection. Events welcome.", 28, 225, []int{2, 3, 4, 5, 6}, 9, 16, "https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=200&q=60"},
		{"Nia Johnson", "Nia's Airbrush", "Airbrush artistry on wheels", "Custom color matching for all skin tones. Ask about express.", 38, 200, []int{1, 3, 4, 5}, 10, 17, "https://images.unsplash.com/photo-1509966756634-9c23dd6e6815?w=200&q=60"},
		{"Hana Kim", "Hana Tan", "Clean, vegan, gorgeous", "Vegan DHA, no parabens. Studio-trained, car-based.", 25, 300, []int{2, 3, 5, 6, 0}, 9, 15, "https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?w=200&q=60"},
		{"Rosa Delgado", "Radiant Rosa", "Glow for your big day", "Wedding + event packages. Group rates for parties.", 50, 175, []int{1, 2, 3, 4, 5, 6}, 8, 18, "https://images.unsplash.com/photo-1548142813-c348350df52b?w=200&q=60"},
		{"Maya Thompson", "Sunset Sessions", "Golden hour, on demand", "Weekend warrior, express tans, last-minute glow rescues.", 22, 350, []int{4, 5, 6, 0}, 12, 19, "https://images.unsplash.com/photo-1502323777036-f29e3972d82f?w=200&q=60"},
	}

	clientNames := []string{"Ava Mitchell", "Liam Carter", "Emma Brooks", "Noah Davis", "Olivia Grant", "Ethan Reed",
		"Sophia Wells", "Mason Cole", "Isabella Ford", "Lucas Hayes", "Mia Powell", "Elijah Stone",
		"Charlotte Lane", "James Foster", "Amelia Scott", "Ben Walker", "Harper Quinn", "Daniel Ortiz",
		"Zoe Ramirez", "Caleb Morgan"}

	providers := []int64{}
	rand.Seed(42)
	pwHash, _ := auth.HashPassword("Password123")
	for i, p := range providerSeed {
		email := fmt.Sprintf("provider%d@glowgo.test", i+1)
		res, err := db.Exec(`INSERT INTO users (email, phone, password_hash, name, role, status, age_confirmed, created_at, updated_at)
			VALUES (?, ?, ?, ?, 'provider', 'active', 1, ?, ?)`, email, fmt.Sprintf("404-555-%04d", 1000+i), pwHash, p.name, now, now)
		if err != nil {
			log.Fatal(err)
		}
		uid, _ := res.LastInsertId()
		lat, lng := atl[i%len(atl)][0], atl[i%len(atl)][1]
		verified := store.Now()
		_, err = db.Exec(`INSERT INTO provider_profiles (user_id, business_name, tagline, bio, photo_url, portfolio,
			license_type, license_number, license_state, insurance_carrier, insurance_policy, insurance_expiry,
			sanitation_cert, sanitation_date, verified_at, status, radius_km, per_km_rate_cents, base_lat, base_lng,
			base_address, buffer_minutes, travel_speed_kmh, payout_bank, provider_tz, free_radius_km, created_at, updated_at)
			VALUES (?,?,?,?,?,?,
			'Salon license', 'LIC-'||?, 'GA', 'StateFarm', 'POL-'||?, date('now','+1 year'),
			'NSTPA Certified', '2024-01-15', ?, 'approved', ?, ?, ?, ?,
			'Atlanta, GA', 30, 30, '•••• 4242', 'America/New_York', 5, ?, ?)`,
			uid, p.biz, p.tagline, p.bio, p.photo, `["`+p.photo+`"]`, i+100, i+200, verified, p.radius, p.perKm, lat, lng, now, now)
		if err != nil {
			log.Fatal(err)
		}
		// services
		var svcIDs []int64
		svcNames := []string{"Signature Glow", "Express Tan", "Ultra Deep", "Bridal Package"}
		svcDur := []int{45, 30, 60, 90}
		svcPrice := []int{6500, 4500, 8000, 15000}
		prepGuides := []string{
			"Shower & exfoliate 8–12h before. No lotion, deodorant, makeup, or perfume. Wear loose dark clothing.",
			"Quick prep: no lotion or deodorant on skin, loose dark clothes. Shower at least 2h before.",
			"Exfoliate 24h before, shave 12h+ before, no oils or moisturizers. Wear loose dark clothing and flip-flops.",
			"Bridal prep: exfoliate 2–3 days out, no lotions after. Bring loose dark clothes; we'll do a patch test first.",
		}
		for j := range svcNames {
			res, err := db.Exec(`INSERT INTO services (provider_id, name, description, duration_minutes, price_cents, active, created_at, prep_guide)
				VALUES (?,?,?,?,?,1,?,?)`, uid, svcNames[j], "Professional sunless tanning at your door.", svcDur[j], svcPrice[j], now, prepGuides[j])
			if err != nil {
				log.Fatal(err)
			}
			id, _ := res.LastInsertId()
			svcIDs = append(svcIDs, id)
		}
		_ = svcIDs
		db.Exec(`INSERT INTO addons (provider_id, name, price_cents, duration_minutes, active, created_at) VALUES (?, 'Face & Décolleté', 1500, 10, 1, ?)`, uid, now)
		db.Exec(`INSERT INTO addons (provider_id, name, price_cents, duration_minutes, active, created_at) VALUES (?, 'Caramel Bronzer', 2000, 5, 1, ?)`, uid, now)
		// availability: weekly template
		for _, d := range p.days {
			db.Exec(`INSERT INTO availability_rules (provider_id, dow, start_minute, end_minute, active) VALUES (?,?,?,?,1)`,
				uid, d, p.openH*60, p.closeH*60)
		}
		// a couple of overrides: blocked tomorrow morning, open next Sunday
		tomorrow := time.Now().AddDate(0, 0, 1).Format("2006-01-02")
		db.Exec(`INSERT INTO avail_overrides (provider_id, date, kind, start_minute, end_minute) VALUES (?,?,'blocked',0,600)`, uid, tomorrow)
		db.Exec(`INSERT INTO avail_overrides (provider_id, date, kind, start_minute, end_minute) VALUES (?,?,'open',0,720)`,
			uid, time.Now().AddDate(0, 0, 7).Format("2006-01-02"))
		providers = append(providers, uid)
	}

	clients := []int64{}
	for i, name := range clientNames {
		parts := strings.Split(name, " ")
		email := fmt.Sprintf("%s%s@glowgo.test", strings.ToLower(parts[0]), strings.ToLower(parts[1]))
		res, err := db.Exec(`INSERT INTO users (email, phone, password_hash, name, role, status, age_confirmed, created_at, updated_at)
			VALUES (?, ?, ?, ?, 'client', 'active', 1, ?, ?)`, email, fmt.Sprintf("678-555-%04d", 2000+i), pwHash, name, now, now)
		if err != nil {
			log.Fatal(err)
		}
		uid, _ := res.LastInsertId()
		code := fmt.Sprintf("GLOW%02d", i+1)
		db.Exec(`INSERT INTO client_profiles (user_id, skin_tone, glow_level, sensitivities, default_address, default_lat, default_lng, credit_cents, referral_code, created_at, updated_at)
			VALUES (?, ?, 'natural', '', 'Atlanta, GA', ?, ?, 0, ?, ?, ?)`,
			uid, fmt.Sprintf("%d", 1+i%5), atl[i%len(atl)][0], atl[i%len(atl)][1], code, now, now)
		clients = append(clients, uid)
	}
	// one pending provider application
	pendEmail := "newprovider@glowgo.test"
	res, _ := db.Exec(`INSERT INTO users (email, phone, password_hash, name, role, status, age_confirmed, created_at, updated_at)
		VALUES (?, '', ?, 'Kendra Lewis', 'provider', 'active', 1, ?, ?)`, pendEmail, pwHash, now, now)
	if pendID, _ := res.LastInsertId(); pendID > 0 {
		db.Exec(`INSERT INTO provider_profiles (user_id, business_name, tagline, bio, license_type, license_number, license_state,
			insurance_carrier, insurance_policy, insurance_expiry, sanitation_cert, sanitation_date, status, radius_km,
			per_km_rate_cents, base_lat, base_lng, base_address, provider_tz, free_radius_km, created_at, updated_at)
			VALUES (?, 'Kendra Glow', 'New on the block', 'Esthetician with 5 years of airbrush experience.', 'Esthetician license', 'LIC-900', 'GA',
			'Geico', 'POL-900', date('now','+1 year'), 'NSTPA Certified', '2024-06-01', 'pending', 20, 300, 33.74, -84.39,
			'Decatur, GA', 'America/New_York', 5, ?, ?)`, pendID, now, now)
	}

	// demo bookings across states (via app for correct money flows)
	a := app.New(st, pay.NewSimulated(), cfg)
	seedNow := time.Now().UTC()
	et, _ := time.LoadLocation("America/New_York")
	for i := 0; i < 6; i++ {
		clientID := clients[i]
		provID := providers[i%len(providers)]
		var svcID int64
		_ = db.QueryRow(`SELECT id FROM services WHERE provider_id=? ORDER BY id LIMIT 1`, provID).Scan(&svcID)
		if svcID == 0 {
			continue
		}
		// pick a slot 3-16 days out at 10:00 ET on a day the provider works
		pd := providerSeed[i%len(providerSeed)]
		off := 3
		for off < 17 {
			d := seedNow.In(et).AddDate(0, 0, off)
			works := false
			for _, wd := range pd.days {
				if int(d.Weekday()) == wd {
					works = true
					break
				}
			}
			if works {
				break
			}
			off++
		}
		day := seedNow.In(et).AddDate(0, 0, off)
		start := time.Date(day.Year(), day.Month(), day.Day(), 10, 0, 0, 0, et)
		in := app.BookingInput{
			ProviderID: provID, ServiceID: svcID, Start: start,
			Address: "Atlanta, GA", Lat: atl[i][0], Lng: atl[i][1], Notes: "Demo booking " + fmt.Sprint(i+1),
			ClientTZ: "America/New_York", IdemKey: fmt.Sprintf("seed-bk-%d", i),
		}
		b, err := a.RequestBooking(context.Background(), &store.User{ID: clientID, Name: clientNames[i], Email: "x@x"}, in)
		if err != nil {
			log.Printf("[seed] booking %d: %v", i, err)
			continue
		}
		switch i {
		case 0: // requested (pending)
		case 1: // confirmed
			_ = a.AcceptBooking(provID, b.ID)
		case 2: // in_progress today
			_ = a.AcceptBooking(provID, b.ID)
			_, _ = db.Exec(`UPDATE bookings SET scheduled_start=?, scheduled_end=?, status='in_progress', started_at=? WHERE id=?`,
				seedNow.Add(-30*time.Minute).Format(time.RFC3339), seedNow.Add(15*time.Minute).Format(time.RFC3339), store.Now(), b.ID)
		case 3: // completed + reviewed
			_ = a.AcceptBooking(provID, b.ID)
			_, _ = db.Exec(`UPDATE bookings SET scheduled_start=?, scheduled_end=? WHERE id=?`,
				seedNow.AddDate(0, 0, -2).Format(time.RFC3339), seedNow.AddDate(0, 0, -2).Add(time.Hour).Format(time.RFC3339), b.ID)
			_ = a.StartBooking(provID, b.ID)
			if _, err := a.IssueConfirmCode(provID, b.ID); err != nil {
				log.Printf("[seed] code %v", err)
			}
			if err := a.ConfirmBooking(context.Background(), clientID, b.ID, mustGetCode(db, b.ID), 2000); err != nil {
				log.Printf("[seed] confirm %v", err)
			}
			_ = a.CreateReview(clientID, b.ID, 5, "Absolute glow", "Even color, on time, great prep guidance. Booked my next one already.", []string{"even color", "on time", "great prep"})
		case 4: // completed (no review yet)
			_ = a.AcceptBooking(provID, b.ID)
			_, _ = db.Exec(`UPDATE bookings SET scheduled_start=?, scheduled_end=? WHERE id=?`,
				seedNow.AddDate(0, 0, -1).Format(time.RFC3339), seedNow.AddDate(0, 0, -1).Add(time.Hour).Format(time.RFC3339), b.ID)
			_ = a.StartBooking(provID, b.ID)
			if _, err := a.IssueConfirmCode(provID, b.ID); err != nil {
				log.Printf("[seed] code %v", err)
			}
			_ = a.ConfirmBooking(context.Background(), clientID, b.ID, mustGetCode(db, b.ID), 0)
		case 5: // cancelled by client (full refund)
			_ = a.AcceptBooking(provID, b.ID)
			_ = a.ClientCancelBooking(context.Background(), clientID, b.ID, "Changed my mind")
		}
	}
	// a few more reviews on other providers for rating depth
	for i := 6; i < 10; i++ {
		clientID := clients[i]
		provID := providers[i%len(providers)]
		var svcID int64
		_ = db.QueryRow(`SELECT id FROM services WHERE provider_id=? ORDER BY id LIMIT 1`, provID).Scan(&svcID)
		if svcID == 0 {
			continue
		}
		start := time.Date(seedNow.In(et).AddDate(0, 0, -5-i).Year(), seedNow.In(et).AddDate(0, 0, -5-i).Month(), seedNow.In(et).AddDate(0, 0, -5-i).Day(), 11, 0, 0, 0, et)
		in := app.BookingInput{ProviderID: provID, ServiceID: svcID, Start: start, Address: "Atlanta, GA",
			Lat: atl[i][0], Lng: atl[i][1], Notes: "Review seed", ClientTZ: "America/New_York", IdemKey: fmt.Sprintf("seed-rev-%d", i)}
		b, err := a.RequestBooking(context.Background(), &store.User{ID: clientID, Name: clientNames[i], Email: "y@y"}, in)
		if err != nil {
			continue
		}
		_ = a.AcceptBooking(provID, b.ID)
		_ = a.StartBooking(provID, b.ID)
		if _, err := a.IssueConfirmCode(provID, b.ID); err == nil {
			_ = a.ConfirmBooking(context.Background(), clientID, b.ID, mustGetCode(db, b.ID), int64(1000+i))
		}
		ratings := []int{5, 5, 4, 4}
		titles := []string{"Loving the glow", "Perfect for prom", "Great experience", "Solid service"}
		bodies := []string{"Even application and great color depth.", "Arrived early, super professional.", "Nice tan, a bit pricey but worth it.", "Good tan, would book again."}
		_ = a.CreateReview(clientID, b.ID, ratings[i%4], titles[i%4], bodies[i%4], []string{"on time", "even color"})
	}

	log.Printf("[seed] done: %d providers, %d clients, 12 providers seeded with availability/services", len(providers), len(clients))
}

func mustGetCode(db *sql.DB, bookingID int64) string {
	var code string
	_ = db.QueryRow(`SELECT confirm_code FROM bookings WHERE id=?`, bookingID).Scan(&code)
	return code
}

var _ = rand.Intn
var _ = sql.ErrNoRows
