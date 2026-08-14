package http

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"glowgo/internal/app"
	"glowgo/internal/money"
	"glowgo/internal/store"
)

func (s *Server) providerFor(r *http.Request) (*store.ProviderProfile, error) {
	return s.Store.ProviderProfile(CurrentUser(r).ID)
}

// --- dashboard ---

func (s *Server) pageProviderDashboard(w http.ResponseWriter, r *http.Request) {
	pp, err := s.providerFor(r)
	if err != nil {
		pp = &store.ProviderProfile{UserID: CurrentUser(r).ID, Status: "pending"}
	}
	if pp.Status == "pending" {
		http.Redirect(w, r, "/provider/application", http.StatusSeeOther)
		return
	}
	bookings, _ := s.Store.ProviderBookings(CurrentUser(r).ID, "confirmed")
	s.render(w, r, "provider_dashboard.html", map[string]any{
		"Profile": pp, "Today": todayBookings(bookings, s.tz(r)), "Upcoming": upcomingBookings(bookings, s.tz(r)),
	})
}

func todayBookings(bs []store.Booking, tz string) []store.Booking {
	var out []store.Booking
	for _, b := range bs {
		if b.ScheduledStart >= todayStart(tz) && b.ScheduledStart < todayEnd(tz) {
			out = append(out, b)
		}
	}
	return out
}

func todayStart(tz string) string {
	loc := tzLoc(tz)
	t := time.Now().In(loc)
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, loc).Format(time.RFC3339)
}

func todayEnd(tz string) string {
	loc := tzLoc(tz)
	t := time.Now().In(loc)
	return time.Date(t.Year(), t.Month(), t.Day(), 23, 59, 59, 0, loc).Format(time.RFC3339)
}

func upcomingBookings(bs []store.Booking, tz string) []store.Booking {
	var out []store.Booking
	for _, b := range bs {
		if b.ScheduledStart >= todayStart(tz) {
			out = append(out, b)
		}
	}
	return out
}

// --- application ---

func (s *Server) pageProviderApplication(w http.ResponseWriter, r *http.Request) {
	pp, err := s.providerFor(r)
	if err != nil {
		pp = &store.ProviderProfile{UserID: CurrentUser(r).ID}
	}
	s.render(w, r, "provider_application.html", map[string]any{"Profile": pp})
}

func (s *Server) postProviderApplication(w http.ResponseWriter, r *http.Request) {
	uid := CurrentUser(r).ID
	now := store.Now()
	business := strings.TrimSpace(r.FormValue("business_name"))
	if business == "" {
		s.flash(w, "Business name is required.")
		http.Redirect(w, r, "/provider/application", http.StatusSeeOther)
		return
	}
	lat, lok := parseFloatF(r.FormValue("lat"))
	lng, gok := parseFloatF(r.FormValue("lng"))
	if !lok || !gok || (lat == 0 && lng == 0) {
		s.flash(w, "Please set your service base location on the map.")
		http.Redirect(w, r, "/provider/application", http.StatusSeeOther)
		return
	}
	radius, _ := parseFloatF(r.FormValue("radius"))
	if radius <= 0 {
		radius = 25
	}
	perKm, _ := parseIntF(r.FormValue("per_km_rate"))
	portfolio := r.Form["portfolio"]
	portfolioJSON, _ := jsonMarshalStrings(portfolio)
	var existing store.ProviderProfile
	hasExisting := s.Store.DB.QueryRow(`SELECT user_id FROM provider_profiles WHERE user_id=?`, uid).Scan(&existing.UserID) == nil

	fields := `business_name=?, tagline=?, bio=?, photo_url=?, portfolio=?, license_type=?, license_number=?,
		license_state=?, insurance_carrier=?, insurance_policy=?, insurance_expiry=?, sanitation_cert=?, sanitation_date=?,
		radius_km=?, per_km_rate_cents=?, base_lat=?, base_lng=?, base_address=?, provider_tz=?, status='pending',
		rejection_reason='', updated_at=?`
	args := []any{
		business, r.FormValue("tagline"), r.FormValue("bio"), r.FormValue("photo_url"), portfolioJSON,
		r.FormValue("license_type"), r.FormValue("license_number"), r.FormValue("license_state"),
		r.FormValue("insurance_carrier"), r.FormValue("insurance_policy"), r.FormValue("insurance_expiry"),
		r.FormValue("sanitation_cert"), r.FormValue("sanitation_date"),
		radius, perKm, lat, lng, r.FormValue("base_address"), r.FormValue("provider_tz"), now,
	}
	if hasExisting {
		if _, err := s.Store.DB.Exec(`UPDATE provider_profiles SET `+fields+` WHERE user_id=?`, append(args, uid)...); err != nil {
			s.fail(w, r, err)
			return
		}
		// resubmission resets status to pending
	} else {
		fields2 := `(user_id, business_name, tagline, bio, photo_url, portfolio, license_type, license_number, license_state,
			insurance_carrier, insurance_policy, insurance_expiry, sanitation_cert, sanitation_date, radius_km, per_km_rate_cents,
			base_lat, base_lng, base_address, provider_tz, status, created_at, updated_at)
			VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'pending', ?, ?)`
		args2 := append([]any{uid}, args[:len(args)-1]...)
		args2 = append(args2, now, now)
		if _, err := s.Store.DB.Exec(`INSERT INTO provider_profiles `+fields2, args2...); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	s.flash(w, "Application submitted! Our team reviews applications within 1–2 business days.")
	http.Redirect(w, r, "/provider/application", http.StatusSeeOther)
}

func jsonMarshalStrings(v []string) (string, error) {
	b, err := json.Marshal(v)
	return string(b), err
}

// --- schedule ---

func (s *Server) pageProviderSchedule(w http.ResponseWriter, r *http.Request) {
	pp, err := s.providerFor(r)
	if err != nil {
		http.Redirect(w, r, "/provider/application", http.StatusSeeOther)
		return
	}
	rules, _ := s.Store.AvailRules(pp.UserID)
	overrides, _ := s.Store.AvailOverrides(pp.UserID)
	bookings, _ := s.Store.ProviderBookings(pp.UserID, "all")
	rulesByDow := map[int]*store.AvailRule{}
	for i := range rules {
		r := rules[i]
		rulesByDow[r.Dow] = &r
	}
	s.render(w, r, "provider_schedule.html", map[string]any{
		"Profile": pp, "Rules": rules, "Overrides": overrides, "Bookings": bookings, "RulesByDow": rulesByDow,
		"DowNames": []string{"Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"},
	})
}

func (s *Server) postScheduleRule(w http.ResponseWriter, r *http.Request) {
	dow, _ := parseIntF(r.FormValue("dow"))
	start, _ := parseIntF(r.FormValue("start"))
	end, _ := parseIntF(r.FormValue("end"))
	if err := s.App.SetWeeklyRule(CurrentUser(r).ID, dow, start, end); err != nil {
		s.flash(w, err.Error())
		http.Redirect(w, r, "/provider/schedule", http.StatusSeeOther)
		return
	}
	s.flash(w, "Availability updated.")
	http.Redirect(w, r, "/provider/schedule", http.StatusSeeOther)
}

func (s *Server) postScheduleRuleRemove(w http.ResponseWriter, r *http.Request) {
	dow, _ := parseIntF(r.PathValue("dow"))
	_ = s.App.RemoveWeeklyRule(CurrentUser(r).ID, dow)
	http.Redirect(w, r, "/provider/schedule", http.StatusSeeOther)
}

func (s *Server) postScheduleOverride(w http.ResponseWriter, r *http.Request) {
	date := r.FormValue("date")
	kind := r.FormValue("kind")
	var start, end *int
	if v, ok := parseIntF(r.FormValue("start")); ok {
		start = &v
	}
	if v, ok := parseIntF(r.FormValue("end")); ok {
		end = &v
	}
	if err := s.App.SetOverride(CurrentUser(r).ID, date, kind, start, end); err != nil {
		s.flash(w, err.Error())
		http.Redirect(w, r, "/provider/schedule", http.StatusSeeOther)
		return
	}
	s.flash(w, "Day override saved.")
	http.Redirect(w, r, "/provider/schedule", http.StatusSeeOther)
}

func (s *Server) postScheduleOverrideRemove(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	_ = s.App.RemoveOverride(CurrentUser(r).ID, id)
	http.Redirect(w, r, "/provider/schedule", http.StatusSeeOther)
}

// --- services ---

func (s *Server) pageProviderServices(w http.ResponseWriter, r *http.Request) {
	pp, err := s.providerFor(r)
	if err != nil {
		http.Redirect(w, r, "/provider/application", http.StatusSeeOther)
		return
	}
	services, _ := s.Store.Services(pp.UserID)
	addons, _ := s.Store.Addons(pp.UserID)
	s.render(w, r, "provider_services.html", map[string]any{"Profile": pp, "Services": services, "Addons": addons})
}

func (s *Server) postProviderService(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimSpace(r.FormValue("name"))
	if name == "" {
		s.flash(w, "Service name is required.")
		http.Redirect(w, r, "/provider/services", http.StatusSeeOther)
		return
	}
	dur, _ := parseIntF(r.FormValue("duration"))
	price, _ := parseIntF(r.FormValue("price"))
	if dur <= 0 || price <= 0 {
		s.flash(w, "Duration and price must be positive.")
		http.Redirect(w, r, "/provider/services", http.StatusSeeOther)
		return
	}
	_, err := s.Store.DB.Exec(`INSERT INTO services (provider_id, name, description, duration_minutes, price_cents, active, created_at)
		VALUES (?,?,?,?,?,1,?)`, CurrentUser(r).ID, name, r.FormValue("description"), dur, price, store.Now())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Service added.")
	http.Redirect(w, r, "/provider/services", http.StatusSeeOther)
}

func (s *Server) postProviderServiceToggle(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	_, _ = s.Store.DB.Exec(`UPDATE services SET active = 1 - active WHERE id=? AND provider_id=?`, id, CurrentUser(r).ID)
	http.Redirect(w, r, "/provider/services", http.StatusSeeOther)
}

func (s *Server) postProviderAddon(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimSpace(r.FormValue("name"))
	if name == "" {
		s.flash(w, "Add-on name is required.")
		http.Redirect(w, r, "/provider/services", http.StatusSeeOther)
		return
	}
	price, _ := parseIntF(r.FormValue("price"))
	dur, _ := parseIntF(r.FormValue("duration"))
	_, err := s.Store.DB.Exec(`INSERT INTO addons (provider_id, name, price_cents, duration_minutes, active, created_at)
		VALUES (?,?,?,?,1,?)`, CurrentUser(r).ID, name, price, dur, store.Now())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Add-on added.")
	http.Redirect(w, r, "/provider/services", http.StatusSeeOther)
}

func (s *Server) postProviderAddonToggle(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	_, _ = s.Store.DB.Exec(`UPDATE addons SET active = 1 - active WHERE id=? AND provider_id=?`, id, CurrentUser(r).ID)
	http.Redirect(w, r, "/provider/services", http.StatusSeeOther)
}

// --- bookings ---

func (s *Server) pageProviderBookings(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	bookings, err := s.Store.ProviderBookings(CurrentUser(r).ID, status)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.render(w, r, "provider_bookings.html", map[string]any{"Bookings": bookings, "Status": status})
}

func (s *Server) pageProviderBookingDetail(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	b, err := s.Store.BookingByID(id)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if b.ProviderID != CurrentUser(r).ID && CurrentUser(r).Role != "admin" {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	messages, _ := s.Store.MessagesForBooking(id)
	review, _ := s.Store.ReviewForBooking(id)
	addons := s.addonsFor(b)
	s.render(w, r, "provider_booking_detail.html", map[string]any{
		"Booking": b, "Messages": messages, "Review": review, "Addons": addons, "IsClient": false,
	})
}

func (s *Server) postProviderAccept(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	if err := s.App.AcceptBooking(CurrentUser(r).ID, id); err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Booking confirmed.")
	http.Redirect(w, r, "/provider/bookings/"+itoa(id), http.StatusSeeOther)
}

func (s *Server) postProviderDecline(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	if err := s.App.DeclineBooking(r.Context(), CurrentUser(r).ID, id); err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Booking declined — client fully refunded.")
	http.Redirect(w, r, "/provider/bookings", http.StatusSeeOther)
}

func (s *Server) postProviderStart(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	if err := s.App.StartBooking(CurrentUser(r).ID, id); err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Service started. Arrive on time!")
	http.Redirect(w, r, "/provider/bookings/"+itoa(id), http.StatusSeeOther)
}

func (s *Server) postProviderComplete(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	if _, err := s.App.IssueConfirmCode(CurrentUser(r).ID, id); err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Service finished. Show the confirmation code to your client — the balance is charged once they confirm.")
	http.Redirect(w, r, "/provider/bookings/"+itoa(id), http.StatusSeeOther)
}

func (s *Server) postProviderNoShow(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	evidence := strings.TrimSpace(r.FormValue("evidence"))
	if err := s.App.MarkNoShow(r.Context(), CurrentUser(r).ID, id, evidence); err != nil {
		s.flash(w, err.Error())
		http.Redirect(w, r, "/provider/bookings/"+itoa(id), http.StatusSeeOther)
		return
	}
	s.flash(w, "Marked as no-show. Balance charged per policy.")
	http.Redirect(w, r, "/provider/bookings/"+itoa(id), http.StatusSeeOther)
}

func (s *Server) postReplyReview(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	reply := r.FormValue("reply")
	if err := s.App.ReplyToReview(CurrentUser(r).ID, id, reply); err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Reply posted.")
	http.Redirect(w, r, "/provider/bookings/"+itoa(id), http.StatusSeeOther)
}

// --- earnings ---

func (s *Server) pageProviderEarnings(w http.ResponseWriter, r *http.Request) {
	pp, err := s.providerFor(r)
	if err != nil {
		http.Redirect(w, r, "/provider/application", http.StatusSeeOther)
		return
	}
	wallet, ledger, err := s.App.ProviderWallet(pp.UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	payouts := []store.Payout{}
	rows, err := s.Store.DB.Query(`SELECT id, provider_id, amount_cents, status, period_start, period_end, method, gateway_ref, created_at, paid_at
		FROM payouts WHERE provider_id=? ORDER BY id DESC LIMIT 20`, pp.UserID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var p store.Payout
			var paidAt *string
			if err := rows.Scan(&p.ID, &p.ProviderID, &p.AmountCents, &p.Status, &p.PeriodStart, &p.PeriodEnd, &p.Method, &p.GatewayRef, &p.CreatedAt, &paidAt); err == nil {
				p.PaidAt = paidAt
				payouts = append(payouts, p)
			}
		}
	}
	commBP := s.App.Setting("commission_bp", 2000)
	s.render(w, r, "provider_earnings.html", map[string]any{
		"Profile": pp, "Wallet": wallet, "Ledger": ledger, "Payouts": payouts,
		"CommissionPct": float64(commBP) / 100, "CommissionLabel": strconv.Itoa(commBP/100) + "%",
		"Balance": money.Cents(wallet.BalanceCents).Format(),
	})
}

// --- profile ---

func (s *Server) pageProviderProfile(w http.ResponseWriter, r *http.Request) {
	pp, err := s.providerFor(r)
	if err != nil {
		http.Redirect(w, r, "/provider/application", http.StatusSeeOther)
		return
	}
	s.render(w, r, "provider_profile.html", map[string]any{"Profile": pp})
}

func (s *Server) postProviderProfile(w http.ResponseWriter, r *http.Request) {
	uid := CurrentUser(r).ID
	now := store.Now()
	_, err := s.Store.DB.Exec(`UPDATE provider_profiles SET business_name=?, tagline=?, bio=?, photo_url=?,
		buffer_minutes=?, payout_bank=?, updated_at=? WHERE user_id=?`,
		r.FormValue("business_name"), r.FormValue("tagline"), r.FormValue("bio"), r.FormValue("photo_url"),
		r.FormValue("buffer_minutes"), r.FormValue("payout_bank"), now, uid)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Profile saved.")
	http.Redirect(w, r, "/provider/profile", http.StatusSeeOther)
}

var _ = app.ErrBadRequest
