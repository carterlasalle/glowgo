package http

import (
	"log"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"glowgo/internal/app"
	"glowgo/internal/auth"
	"glowgo/internal/money"
	"glowgo/internal/sched"
	"glowgo/internal/store"
)

// --- client home: map + list ---

func (s *Server) pageClientHome(w http.ResponseWriter, r *http.Request) {
	lat, lng, _ := defaultCoords(r)
	s.render(w, r, "client_home.html", map[string]any{
		"Lat": lat, "Lng": lng, "Query": r.URL.Query(),
	})
}

func defaultCoords(r *http.Request) (float64, float64, bool) {
	if v := r.URL.Query().Get("lat"); v != "" {
		if lat, ok := parseFloatF(v); ok {
			if lng, ok := parseFloatF(r.URL.Query().Get("lng")); ok {
				return lat, lng, true
			}
		}
	}
	// default: midtown Atlanta (dense demo city)
	return 33.7490, -84.3880, false
}

func (s *Server) pageClientSearch(w http.ResponseWriter, r *http.Request) {
	providers := s.runSearch(r)
	if r.Header.Get("HX-Request") != "" {
		s.render(w, r, "partial_provider_list.html", map[string]any{"Providers": providers})
		return
	}
	s.render(w, r, "client_search.html", map[string]any{"Providers": providers})
}

func (s *Server) runSearch(r *http.Request) []store.ProviderCard {
	lat, lng, _ := defaultCoords(r)
	radius := 25.0
	if v, ok := parseFloatF(r.URL.Query().Get("radius")); ok && v > 0 {
		radius = v
	}
	f := store.SearchFilters{Lat: lat, Lng: lng, RadiusKm: radius}
	if v, ok := parseFloatF(r.URL.Query().Get("min_rating")); ok {
		f.MinRating = v
	}
	if v, ok := parseFloatF(r.URL.Query().Get("max_price")); ok {
		f.MaxPriceCents = int64(v * 100)
	}
	if v := r.URL.Query().Get("service"); v != "" {
		if id, ok := parseIntF(v); ok {
			f.ServiceID = int64(id)
		} else {
			f.HasServiceName = v
		}
	}
	providers, err := s.Store.SearchProviders(f)
	if err != nil {
		log.Printf("[search] %v", err)
		return nil
	}
	// sort by distance
	sort.Slice(providers, func(i, j int) bool { return providers[i].DistanceKm < providers[j].DistanceKm })
	// next available slot for each (cheap at this scale)
	leadMin := s.App.Setting("lead_hours", 2) * 60
	bufMin := 30
	speed := 30.0
	for i := range providers {
		nt, err := s.Store.NextSlot(providers[i].UserID, time.Now().UTC(), leadMin, bufMin, speed)
		if err == nil {
			providers[i].NextSlot = nt.Format(time.RFC3339)
		}
	}
	return providers
}

// --- provider detail + booking ---

func (s *Server) pageProviderDetail(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	pp, err := s.Store.ProviderProfile(id)
	if err != nil || pp.Status != "approved" {
		http.NotFound(w, r)
		return
	}
	services, _ := s.Store.Services(id)
	addons, _ := s.Store.Addons(id)
	reviews, _ := s.Store.ReviewsForProvider(id)
	fav := 0
	if u := CurrentUser(r); u != nil && u.Role == "client" {
		_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM favorites WHERE client_id=? AND provider_id=?`, u.ID, id).Scan(&fav)
	}
	depositBP := s.App.Setting("deposit_bp", 3000)
	firstSvcID := int64(0)
	if len(services) > 0 {
		firstSvcID = services[0].ID
	}
	s.render(w, r, "client_provider_detail.html", map[string]any{
		"Profile": pp, "Services": services, "Addons": addons, "Reviews": reviews, "Fav": fav,
		"DepositBP": depositBP, "FirstSvcID": firstSvcID,
		"Today": time.Now().In(tzLoc(clientTZ(r))).Format("2006-01-02"),
	})
}

// partialSlots: slot grid for provider on a date (htmx target).
func (s *Server) partialSlots(w http.ResponseWriter, r *http.Request) {
	pid := pathInt(r, "id")
	pp, err := s.Store.ProviderProfile(pid)
	if err != nil || pp.Status != "approved" {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	dateStr := r.URL.Query().Get("date")
	if dateStr == "" {
		dateStr = time.Now().In(tzLoc(clientTZ(r))).Format("2006-01-02")
	}
	day, err := time.ParseInLocation("2006-01-02", dateStr, tzLoc(clientTZ(r)))
	if err != nil {
		http.Error(w, "bad date", http.StatusBadRequest)
		return
	}
	svcID := r.URL.Query().Get("service")
	duration := 30
	if svcID != "" {
		if id, ok := parseIntF(svcID); ok {
			if sv, err := s.Store.ServiceByID(int64(id)); err == nil && sv.ProviderID == pid {
				duration = sv.DurationMinutes
			}
		}
	}
	// add addon durations
	for _, a := range r.URL.Query()["addons"] {
		if id, ok := parseIntF(a); ok {
			_ = id
		}
	}
	rules, _ := s.Store.AvailRules(pid)
	overrides, _ := s.Store.AvailOverrides(pid)
	existing, _ := s.Store.ActiveBookings(pid)
	loc := tzLoc(pp.ProviderTZ)
	dayLocal := time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, loc)
	windows := sched.OpenWindows(schedRulesFromStore(rules), schedOverridesFromStore(overrides), loc, dayLocal)
	leadMin := s.App.Setting("lead_hours", 2) * 60
	eng := &sched.Engine{}
	slots := eng.Slots(windows, duration, pp.BufferMinutes, leadMin, schedExistingFromStore(existing), 0, 0, pp.TravelSpeedKmh)
	s.render(w, r, "partial_slots.html", map[string]any{
		"Slots": slots, "Date": dateStr, "ProviderID": pid, "SvcID": svcID, "TZ": clientTZ(r),
	})
}

func (s *Server) postBooking(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if !s.bookRL.Allow("book:" + u.Email) {
		http.Error(w, "Too many booking requests. Try again later.", http.StatusTooManyRequests)
		return
	}
	providerID := pathInt(r, "id")
	if providerID == 0 {
		providerID = parseIntForm(r, "provider_id")
	}
	svcID := parseIntForm(r, "service_id")
	dateStr := r.FormValue("date")
	timeStr := r.FormValue("time")
	address := strings.TrimSpace(r.FormValue("address"))
	latStr := r.FormValue("lat")
	lngStr := r.FormValue("lng")
	notes := strings.TrimSpace(r.FormValue("notes"))
	tz := clientTZ(r)
	idem := r.FormValue("idem")

	if svcID == 0 || dateStr == "" || timeStr == "" || address == "" || latStr == "" || lngStr == "" {
		s.flash(w, "Please choose a service, time, and address.")
		http.Redirect(w, r, "/app/providers/"+itoa(providerID), http.StatusSeeOther)
		return
	}
	lat, lok := parseFloatF(latStr)
	lng, gok := parseFloatF(lngStr)
	if !lok || !gok {
		s.flash(w, "Could not read your address location. Try searching again.")
		http.Redirect(w, r, "/app/providers/"+itoa(providerID), http.StatusSeeOther)
		return
	}
	start, err := time.ParseInLocation("2006-01-02 15:04", dateStr+" "+timeStr, tzLoc(tz))
	if err != nil {
		s.flash(w, "Invalid date or time.")
		http.Redirect(w, r, "/app/providers/"+itoa(providerID), http.StatusSeeOther)
		return
	}
	if idem == "" {
		idem = "bk-" + auth.NewToken()
	}
	var addonIDs []int64
	for _, a := range r.Form["addons"] {
		if id, ok := parseIntF(a); ok {
			addonIDs = append(addonIDs, int64(id))
		}
	}
	_, err = s.App.RequestBooking(r.Context(), u, app.BookingInput{
		ProviderID: providerID, ServiceID: svcID, AddonIDs: addonIDs,
		Start: start.UTC(), Address: address, Lat: lat, Lng: lng, Notes: notes, ClientTZ: tz, IdemKey: idem,
	})
	if err != nil {
		s.flash(w, err.Error())
		http.Redirect(w, r, "/app/providers/"+itoa(providerID), http.StatusSeeOther)
		return
	}
	s.flash(w, "Booking requested! Your deposit is protected — the provider has 60 minutes to confirm.")
	http.Redirect(w, r, "/app/bookings", http.StatusSeeOther)
}

// --- bookings ---

func (s *Server) pageClientBookings(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	bookings, err := s.Store.ClientBookings(u.ID, 100)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.render(w, r, "client_bookings.html", map[string]any{"Bookings": bookings})
}

func (s *Server) pageBookingDetail(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	b, err := s.Store.BookingByID(id)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	u := CurrentUser(r)
	if u.Role == "client" && b.ClientID != u.ID {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	messages, _ := s.Store.MessagesForBooking(id)
	review, _ := s.Store.ReviewForBooking(id)
	addons := s.addonsFor(b)
	var prepGuide string
	if sv, err := s.Store.ServiceByID(b.ServiceID); err == nil {
		prepGuide = sv.PrepGuide
	}
	s.render(w, r, "client_booking_detail.html", map[string]any{
		"Booking": b, "Messages": messages, "Review": review, "Addons": addons, "IsClient": u.Role == "client",
		"PrepGuide": prepGuide,
	})
}

func (s *Server) addonsFor(b *store.Booking) []store.Addon {
	var out []store.Addon
	for _, id := range b.AddonIDList() {
		var a store.Addon
		err := s.Store.DB.QueryRow(`SELECT id, provider_id, name, price_cents, duration_minutes, active, created_at FROM addons WHERE id=?`, id).Scan(
			&a.ID, &a.ProviderID, &a.Name, &a.PriceCents, &a.DurationMinutes, &a.Active, &a.CreatedAt)
		if err == nil {
			out = append(out, a)
		}
	}
	return out
}

func (s *Server) postCancelBooking(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	reason := strings.TrimSpace(r.FormValue("reason"))
	if reason == "" {
		reason = "Client cancelled"
	}
	err := s.App.ClientCancelBooking(r.Context(), CurrentUser(r).ID, id, reason)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Booking cancelled. Refunds follow our cancellation policy.")
	http.Redirect(w, r, "/app/bookings/"+itoa(id), http.StatusSeeOther)
}

func (s *Server) postClientConfirm(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	code := strings.TrimSpace(r.FormValue("code"))
	tip, _ := parseIntF(r.FormValue("tip"))
	if err := s.App.ConfirmBooking(r.Context(), CurrentUser(r).ID, id, code, int64(tip)); err != nil {
		if err == app.ErrCardDeclined {
			s.flash(w, "Card declined for the balance — try again or use another card.")
		} else {
			s.flash(w, err.Error())
		}
		http.Redirect(w, r, "/app/bookings/"+itoa(id), http.StatusSeeOther)
		return
	}
	s.flash(w, "Payment confirmed — enjoy your glow!")
	http.Redirect(w, r, "/app/bookings/"+itoa(id), http.StatusSeeOther)
}

func (s *Server) postMessage(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	body := r.FormValue("body")
	if !s.msgRL.Allow("msg:" + CurrentUser(r).Email) {
		http.Error(w, "Slow down — you're sending messages too fast.", http.StatusTooManyRequests)
		return
	}
	if err := s.App.SendMessage(CurrentUser(r).ID, id, body); err != nil {
		s.fail(w, r, err)
		return
	}
	back := "/app/bookings/" + itoa(id)
	if strings.HasPrefix(r.URL.Path, "/provider/") {
		back = "/provider/bookings/" + itoa(id)
	}
	http.Redirect(w, r, back, http.StatusSeeOther)
}

func (s *Server) postReview(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	rating, _ := parseIntF(r.FormValue("rating"))
	title := strings.TrimSpace(r.FormValue("title"))
	body := strings.TrimSpace(r.FormValue("body"))
	var tags []string
	for _, t := range r.Form["tags"] {
		if t != "" {
			tags = append(tags, t)
		}
	}
	if err := s.App.CreateReview(CurrentUser(r).ID, id, rating, title, body, tags); err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Thanks for reviewing your glow!")
	http.Redirect(w, r, "/app/bookings/"+itoa(id), http.StatusSeeOther)
}

func (s *Server) postDispute(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	reason := strings.TrimSpace(r.FormValue("reason"))
	if reason == "" {
		s.flash(w, "Please describe the issue.")
		http.Redirect(w, r, "/app/bookings/"+itoa(id), http.StatusSeeOther)
		return
	}
	if err := s.App.OpenDispute(CurrentUser(r).ID, id, reason); err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Dispute opened. Our team will review it within 48 hours.")
	http.Redirect(w, r, "/app/bookings/"+itoa(id), http.StatusSeeOther)
}

func (s *Server) postToggleFavorite(w http.ResponseWriter, r *http.Request) {
	pid := pathInt(r, "pid")
	on, err := s.App.ToggleFavorite(CurrentUser(r).ID, pid)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if r.Header.Get("HX-Request") != "" {
		w.Header().Set("HX-Trigger", "favorite-updated")
		w.Write([]byte(favButton(on)))
		return
	}
	http.Redirect(w, r, "/app/providers/"+itoa(pid), http.StatusSeeOther)
}

func favButton(on bool) string {
	if on {
		return `<button class="btn btn-heart active" data-testid="fav-toggle">♥ Saved</button>`
	}
	return `<button class="btn btn-heart" data-testid="fav-toggle">♡ Save</button>`
}

// --- profile + notifications ---

func (s *Server) pageClientProfile(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	profile, err := s.Store.ClientProfile(u.ID)
	if err != nil {
		profile = &store.ClientProfile{UserID: u.ID}
	}
	s.render(w, r, "client_profile.html", map[string]any{
		"Profile": profile, "User": u, "Credits": money.Cents(profile.CreditCents).Format(),
	})
}

func (s *Server) postClientProfile(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	name := strings.TrimSpace(r.FormValue("name"))
	phone := strings.TrimSpace(r.FormValue("phone"))
	skin := r.FormValue("skin_tone")
	glow := r.FormValue("glow_level")
	sens := strings.TrimSpace(r.FormValue("sensitivities"))
	addr := strings.TrimSpace(r.FormValue("default_address"))
	latStr, lngStr := r.FormValue("lat"), r.FormValue("lng")
	now := store.Now()
	if name != "" {
		if _, err := s.Store.DB.Exec(`UPDATE users SET name=?, phone=?, updated_at=? WHERE id=?`, name, phone, now, u.ID); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	var lat, lng float64
	lat, _ = parseFloatF(latStr)
	lng, _ = parseFloatF(lngStr)
	if _, err := s.Store.DB.Exec(`UPDATE client_profiles SET skin_tone=?, glow_level=?, sensitivities=?, default_address=?, default_lat=?, default_lng=?, updated_at=? WHERE user_id=?`,
		skin, glow, sens, addr, lat, lng, now, u.ID); err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Profile updated.")
	http.Redirect(w, r, "/app/profile", http.StatusSeeOther)
}

func (s *Server) pageNotifications(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	notifs, _ := s.Store.NotificationsForUser(u.ID)
	s.render(w, r, "notifications.html", map[string]any{"Notifications": notifs})
}

func (s *Server) postNotificationsRead(w http.ResponseWriter, r *http.Request) {
	_ = s.App.MarkNotificationsRead(CurrentUser(r).ID)
	http.Redirect(w, r, "/app/notifications", http.StatusSeeOther)
}

// helpers
func parseIntForm(r *http.Request, key string) int64 {
	v, _ := parseIntF(r.FormValue(key))
	return int64(v)
}

func itoa(v int64) string { return strconv.FormatInt(v, 10) }

func schedRulesFromStore(rs []store.AvailRule) []sched.Rule {
	out := make([]sched.Rule, 0, len(rs))
	for _, r := range rs {
		out = append(out, sched.Rule{Dow: r.Dow, StartMinute: r.StartMinute, EndMinute: r.EndMinute, Active: r.Active == 1})
	}
	return out
}

func schedOverridesFromStore(os []store.AvailOverride) []sched.Override {
	out := make([]sched.Override, 0, len(os))
	for _, o := range os {
		out = append(out, sched.Override{Date: o.Date, Kind: o.Kind, StartMinute: o.StartMinute, EndMinute: o.EndMinute})
	}
	return out
}

func schedExistingFromStore(bs []store.Booking) []sched.ExistingBooking {
	out := make([]sched.ExistingBooking, 0, len(bs))
	for _, b := range bs {
		s, err1 := time.Parse(time.RFC3339, b.ScheduledStart)
		e, err2 := time.Parse(time.RFC3339, b.ScheduledEnd)
		if err1 != nil || err2 != nil {
			continue
		}
		out = append(out, sched.ExistingBooking{Start: s, End: e, Lat: b.Lat, Lng: b.Lng})
	}
	return out
}
