package http

import (
	"encoding/json"
	"net/http"
	"strings"

	"glowgo/internal/app"
	"glowgo/internal/auth"
	"glowgo/internal/money"
	"glowgo/internal/store"
)

// --- dashboard ---

func (s *Server) pageAdminDashboard(w http.ResponseWriter, r *http.Request) {
	stats, err := s.Store.DashboardStats()
	if err != nil {
		s.fail(w, r, err)
		return
	}
	byDay, _ := s.Store.BookingsByDay(14)
	recent, _ := s.Store.AllBookings("")
	if len(recent) > 8 {
		recent = recent[:8]
	}
	s.render(w, r, "admin_dashboard.html", map[string]any{
		"Stats": stats, "ByDay": byDay, "Recent": recent,
		"GMV": money.Cents(stats.GMV30d).Format(), "Comm": money.Cents(stats.Commission30d).Format(),
	})
}

// --- providers ---

func (s *Server) pageAdminProviders(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	providers, err := s.Store.AllProviders(status)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.render(w, r, "admin_providers.html", map[string]any{"Providers": providers, "Status": status})
}

func (s *Server) postAdminProviderReview(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	action := r.FormValue("action") // approve | reject | suspend | restore
	note := strings.TrimSpace(r.FormValue("note"))
	now := store.Now()
	switch action {
	case "approve":
		_, err := s.Store.DB.Exec(`UPDATE provider_profiles SET status='approved', verified_at=COALESCE(verified_at,?), verification_note=?, updated_at=? WHERE user_id=?`,
			now, note, now, id)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		s.App.Audit(CurrentUser(r).ID, "admin", "provider_approve", "provider", id, note, authIP(r))
		s.App.Notify(id, "application", "Welcome to GlowGo!", "Your provider application was approved. Set up your services and availability to start taking bookings.", "/provider/schedule")
	case "reject":
		_, err := s.Store.DB.Exec(`UPDATE provider_profiles SET status='rejected', rejection_reason=?, verified_at=NULL, updated_at=? WHERE user_id=?`,
			note, now, id)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		s.App.Audit(CurrentUser(r).ID, "admin", "provider_reject", "provider", id, note, authIP(r))
		s.App.Notify(id, "application", "Application not approved", "Your provider application was not approved: "+note, "/provider/application")
	case "suspend":
		_, err := s.Store.DB.Exec(`UPDATE provider_profiles SET status='suspended', updated_at=? WHERE user_id=?`, now, id)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		s.cancelFutureBookings(r, id, "Provider suspended by GlowGo")
		s.App.Audit(CurrentUser(r).ID, "admin", "provider_suspend", "provider", id, note, authIP(r))
		s.App.Notify(id, "suspension", "Account suspended", "Your provider account was suspended. Contact support.", "/")
	case "restore":
		_, err := s.Store.DB.Exec(`UPDATE provider_profiles SET status='approved', updated_at=? WHERE user_id=?`, now, id)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		s.App.Audit(CurrentUser(r).ID, "admin", "provider_restore", "provider", id, note, authIP(r))
	}
	s.flash(w, "Provider updated.")
	http.Redirect(w, r, "/admin/providers?status="+r.FormValue("back"), http.StatusSeeOther)
}

func (s *Server) cancelFutureBookings(r *http.Request, providerID int64, reason string) {
	rows, err := s.Store.DB.Query(`SELECT id FROM bookings WHERE provider_id=? AND status IN ('confirmed','requested') AND scheduled_start > ?`,
		providerID, store.Now())
	if err != nil {
		return
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		_ = rows.Scan(&id)
		ids = append(ids, id)
	}
	for _, id := range ids {
		// full refund path via decline semantics
		_ = s.App.DeclineBooking(r.Context(), providerID, id)
		_, _ = s.Store.DB.Exec(`UPDATE bookings SET cancel_reason=? WHERE id=?`, reason, id)
	}
}

// --- users ---

func (s *Server) pageAdminUsers(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	users, _ := s.Store.SearchUsers(q)
	s.render(w, r, "admin_users.html", map[string]any{"Users": users, "Q": q})
}

func (s *Server) postAdminUserStatus(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	action := r.FormValue("action")
	now := store.Now()
	if action == "suspend" {
		_, err := s.Store.DB.Exec(`UPDATE users SET status='suspended', updated_at=? WHERE id=? AND role != 'admin'`, now, id)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		// cancel client's future bookings
		rows, _ := s.Store.DB.Query(`SELECT id, provider_id FROM bookings WHERE client_id=? AND status IN ('requested','confirmed')`, id)
		defer rows.Close()
		for rows.Next() {
			var bid, pid int64
			if rows.Scan(&bid, &pid) == nil {
				_ = s.App.DeclineBooking(r.Context(), pid, bid)
			}
		}
		s.App.Audit(CurrentUser(r).ID, "admin", "user_suspend", "user", id, "", authIP(r))
	} else {
		_, err := s.Store.DB.Exec(`UPDATE users SET status='active', updated_at=? WHERE id=?`, now, id)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		s.App.Audit(CurrentUser(r).ID, "admin", "user_restore", "user", id, "", authIP(r))
	}
	s.flash(w, "User updated.")
	http.Redirect(w, r, "/admin/users?q="+r.FormValue("q"), http.StatusSeeOther)
}

// --- bookings ---

func (s *Server) pageAdminBookings(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	bookings, err := s.Store.AllBookings(status)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.render(w, r, "admin_bookings.html", map[string]any{"Bookings": bookings, "Status": status})
}

// --- disputes ---

func (s *Server) pageAdminDisputes(w http.ResponseWriter, r *http.Request) {
	disputes, _ := s.Store.OpenDisputes()
	s.render(w, r, "admin_disputes.html", map[string]any{"Disputes": disputes})
}

func (s *Server) pageAdminDisputeDetail(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	d, err := s.Store.DisputeByID(id)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	b, _ := s.Store.BookingByID(d.BookingID)
	messages, _ := s.Store.MessagesForBooking(d.BookingID)
	s.render(w, r, "admin_dispute_detail.html", map[string]any{"Dispute": d, "Booking": b, "Messages": messages})
}

func (s *Server) postAdminResolveDispute(w http.ResponseWriter, r *http.Request) {
	if !s.adminReauth(w, r) {
		return
	}
	id := pathInt(r, "id")
	resolution := r.FormValue("resolution")
	refundCents, _ := parseIntF(r.FormValue("refund"))
	notes := r.FormValue("notes")
	if err := s.App.ResolveDispute(r.Context(), CurrentUser(r).ID, id, resolution, money.Cents(int64(refundCents)), notes); err != nil {
		s.fail(w, r, err)
		return
	}
	s.App.Audit(CurrentUser(r).ID, "admin", "dispute_resolve", "dispute", id, resolution+" refund="+itoa(int64(refundCents)), authIP(r))
	s.flash(w, "Dispute resolved.")
	http.Redirect(w, r, "/admin/disputes", http.StatusSeeOther)
}

// --- reports ---

func (s *Server) pageAdminReports(w http.ResponseWriter, r *http.Request) {
	reports, _ := s.Store.OpenReports()
	s.render(w, r, "admin_reports.html", map[string]any{"Reports": reports})
}

func (s *Server) postAdminResolveReport(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	resolution := r.FormValue("resolution")
	if err := s.App.ResolveReport(CurrentUser(r).ID, id, resolution); err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Report handled.")
	http.Redirect(w, r, "/admin/reports", http.StatusSeeOther)
}

// --- reviews ---

func (s *Server) pageAdminReviews(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	reviews, _ := s.Store.AllReviews(status)
	s.render(w, r, "admin_reviews.html", map[string]any{"Reviews": reviews, "Status": status})
}

func (s *Server) postAdminReviewToggle(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	status := r.FormValue("status")
	if err := s.App.ModerationToggleReview(CurrentUser(r).ID, id, status); err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Review updated.")
	http.Redirect(w, r, "/admin/reviews?status="+r.FormValue("back"), http.StatusSeeOther)
}

// --- payouts ---

func (s *Server) pageAdminPayouts(w http.ResponseWriter, r *http.Request) {
	payouts, _ := s.Store.AllPayouts()
	wallets, _ := s.Store.WalletList()
	total := int64(0)
	for _, w := range wallets {
		total += w.BalanceCents
	}
	s.render(w, r, "admin_payouts.html", map[string]any{
		"Payouts": payouts, "Wallets": wallets, "TotalPending": money.Cents(total).Format(),
	})
}

func (s *Server) postAdminRunPayouts(w http.ResponseWriter, r *http.Request) {
	if !s.adminReauth(w, r) {
		return
	}
	out, err := s.App.RunPayouts(CurrentUser(r).ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.flash(w, "Payout run complete: "+itoa(int64(len(out)))+" provider(s) paid.")
	http.Redirect(w, r, "/admin/payouts", http.StatusSeeOther)
}

// adminReauth (S5): money-moving admin actions require the admin's password.
func (s *Server) adminReauth(w http.ResponseWriter, r *http.Request) bool {
	u := CurrentUser(r)
	if u == nil || u.Role != "admin" {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return false
	}
	pw := r.FormValue("admin_password")
	if !auth.CheckPassword(u.PasswordHash, pw) {
		s.flash(w, "Confirm your admin password to continue.")
		http.Redirect(w, r, r.URL.Path, http.StatusSeeOther)
		return false
	}
	return true
}

// --- settings ---

func (s *Server) pageAdminSettings(w http.ResponseWriter, r *http.Request) {
	keys := []string{"commission_bp", "deposit_bp", "accept_window_minutes", "lead_hours", "client_cancel_full_hours",
		"no_show_grace_minutes", "provider_cancel_credit_cents", "referral_credit_cents", "glowpoints_per_dollar",
		"glowpoints_threshold", "glowpoints_redeem_cents", "search_radius_km", "max_search_radius_km", "booking_rate_hour"}
	vals := map[string]string{}
	for _, k := range keys {
		vals[k] = itoa(int64(s.App.Setting(k, 0)))
	}
	s.render(w, r, "admin_settings.html", map[string]any{"Vals": vals, "Keys": keys})
}

func (s *Server) postAdminSettings(w http.ResponseWriter, r *http.Request) {
	adminID := CurrentUser(r).ID
	updates := map[string]string{
		"commission_bp": r.FormValue("commission_bp"), "deposit_bp": r.FormValue("deposit_bp"),
		"accept_window_minutes": r.FormValue("accept_window_minutes"), "lead_hours": r.FormValue("lead_hours"),
		"client_cancel_full_hours": r.FormValue("client_cancel_full_hours"),
		"no_show_grace_minutes":    r.FormValue("no_show_grace_minutes"),
		"provider_cancel_credit_cents": r.FormValue("provider_cancel_credit_cents"),
		"referral_credit_cents":        r.FormValue("referral_credit_cents"),
		"glowpoints_per_dollar":        r.FormValue("glowpoints_per_dollar"),
		"glowpoints_threshold":         r.FormValue("glowpoints_threshold"),
		"glowpoints_redeem_cents":      r.FormValue("glowpoints_redeem_cents"),
		"search_radius_km":             r.FormValue("search_radius_km"),
		"max_search_radius_km":         r.FormValue("max_search_radius_km"),
		"booking_rate_hour":            r.FormValue("booking_rate_hour"),
	}
	for k, v := range updates {
		if v == "" {
			continue
		}
		_ = s.Store.SetSetting(nil, k, v, adminID)
	}
	s.App.Audit(adminID, "admin", "settings_update", "", 0, "platform settings changed", authIP(r))
	s.flash(w, "Settings saved.")
	http.Redirect(w, r, "/admin/settings", http.StatusSeeOther)
}

// --- audit ---

func (s *Server) pageAdminAudit(w http.ResponseWriter, r *http.Request) {
	logs, _ := s.Store.AuditLog(200)
	s.render(w, r, "admin_audit.html", map[string]any{"Logs": logs})
}

func authIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		return strings.Split(xff, ",")[0]
	}
	return r.RemoteAddr
}

var _ = app.ErrNotFound
var _ = json.Marshal
