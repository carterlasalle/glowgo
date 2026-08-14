package http

import (
	"net/http"
)

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()

	// static assets (embedded)
	mux.Handle("/static/", http.StripPrefix("/static/", http.FileServer(http.FS(staticFS))))

	// public
	mux.HandleFunc("GET /{$}", s.logReq(s.pageLanding))
	mux.HandleFunc("GET /signup", s.logReq(s.pageSignup))
	mux.HandleFunc("POST /signup", s.logReq(s.csrfCheck(s.postSignup)))
	mux.HandleFunc("GET /login", s.logReq(s.pageLogin))
	mux.HandleFunc("POST /login", s.logReq(s.csrfCheck(s.postLogin)))
	mux.HandleFunc("POST /logout", s.logReq(s.csrfCheck(s.postLogout)))
	mux.HandleFunc("GET /providers/{id}", s.logReq(s.pageProviderPublic))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ok")) })

	// client app
	mux.HandleFunc("GET /app", s.logReq(s.session(s.requireAuth(s.requireRole("client", "admin")(s.pageClientHome)))))
	mux.HandleFunc("GET /app/search", s.logReq(s.session(s.requireAuth(s.requireRole("client", "admin")(s.pageClientSearch)))))
	mux.HandleFunc("GET /app/providers/{id}", s.logReq(s.session(s.requireAuth(s.requireRole("client", "admin")(s.pageProviderDetail)))))
	mux.HandleFunc("GET /app/providers/{id}/slots", s.logReq(s.session(s.requireAuth(s.requireRole("client", "admin")(s.partialSlots)))))
	mux.HandleFunc("POST /app/bookings", s.logReq(s.session(s.csrfCheck(s.requireAuth(s.requireRole("client", "admin")(s.postBooking))))))
	mux.HandleFunc("GET /app/bookings", s.logReq(s.session(s.requireAuth(s.requireRole("client", "admin")(s.pageClientBookings)))))
	mux.HandleFunc("GET /app/bookings/{id}", s.logReq(s.session(s.requireAuth(s.requireRole("client", "admin")(s.pageBookingDetail)))))
	mux.HandleFunc("POST /app/bookings/{id}/cancel", s.logReq(s.session(s.csrfCheck(s.requireAuth(s.requireRole("client", "admin")(s.postCancelBooking))))))
	mux.HandleFunc("POST /app/bookings/{id}/confirm", s.logReq(s.session(s.csrfCheck(s.requireAuth(s.requireRole("client", "admin")(s.postClientConfirm))))))
	mux.HandleFunc("POST /app/bookings/{id}/message", s.logReq(s.session(s.csrfCheck(s.requireAuth(s.requireRole("client", "admin")(s.postMessage))))))
	mux.HandleFunc("POST /app/bookings/{id}/review", s.logReq(s.session(s.csrfCheck(s.requireAuth(s.requireRole("client", "admin")(s.postReview))))))
	mux.HandleFunc("POST /app/bookings/{id}/dispute", s.logReq(s.session(s.csrfCheck(s.requireAuth(s.requireRole("client", "admin")(s.postDispute))))))
	mux.HandleFunc("POST /app/favorites/{pid}/toggle", s.logReq(s.session(s.csrfCheck(s.requireAuth(s.requireRole("client", "admin")(s.postToggleFavorite))))))
	mux.HandleFunc("GET /app/profile", s.logReq(s.session(s.requireAuth(s.requireRole("client", "admin")(s.pageClientProfile)))))
	mux.HandleFunc("POST /app/profile", s.logReq(s.session(s.csrfCheck(s.requireAuth(s.requireRole("client", "admin")(s.postClientProfile))))))
	mux.HandleFunc("GET /app/notifications", s.logReq(s.session(s.requireAuth(s.requireRole("client", "admin")(s.pageNotifications)))))
	mux.HandleFunc("POST /app/notifications/read", s.logReq(s.session(s.csrfCheck(s.requireAuth(s.requireRole("client", "admin")(s.postNotificationsRead))))))

	// provider app
	mux.HandleFunc("GET /provider", s.logReq(s.session(s.requireRole("provider", "admin")(s.pageProviderDashboard))))
	mux.HandleFunc("GET /provider/application", s.logReq(s.session(s.requireRole("provider", "admin")(s.pageProviderApplication))))
	mux.HandleFunc("POST /provider/application", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderApplication)))))
	mux.HandleFunc("GET /provider/schedule", s.logReq(s.session(s.requireRole("provider", "admin")(s.pageProviderSchedule))))
	mux.HandleFunc("POST /provider/schedule/rule", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postScheduleRule)))))
	mux.HandleFunc("POST /provider/schedule/rule/{dow}/remove", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postScheduleRuleRemove)))))
	mux.HandleFunc("POST /provider/schedule/override", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postScheduleOverride)))))
	mux.HandleFunc("POST /provider/schedule/override/{id}/remove", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postScheduleOverrideRemove)))))
	mux.HandleFunc("GET /provider/services", s.logReq(s.session(s.requireRole("provider", "admin")(s.pageProviderServices))))
	mux.HandleFunc("POST /provider/services", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderService)))))
	mux.HandleFunc("POST /provider/services/{id}/toggle", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderServiceToggle)))))
	mux.HandleFunc("POST /provider/addons", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderAddon)))))
	mux.HandleFunc("POST /provider/addons/{id}/toggle", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderAddonToggle)))))
	mux.HandleFunc("GET /provider/bookings", s.logReq(s.session(s.requireRole("provider", "admin")(s.pageProviderBookings))))
	mux.HandleFunc("GET /provider/bookings/{id}", s.logReq(s.session(s.requireRole("provider", "admin")(s.pageProviderBookingDetail))))
	mux.HandleFunc("POST /provider/bookings/{id}/accept", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderAccept)))))
	mux.HandleFunc("POST /provider/bookings/{id}/decline", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderDecline)))))
	mux.HandleFunc("POST /provider/bookings/{id}/start", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderStart)))))
	mux.HandleFunc("POST /provider/bookings/{id}/complete", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderComplete)))))
	mux.HandleFunc("POST /provider/bookings/{id}/noshow", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderNoShow)))))
	mux.HandleFunc("POST /provider/bookings/{id}/message", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postMessage)))))
	mux.HandleFunc("POST /provider/bookings/{id}/reply", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postReplyReview)))))
	mux.HandleFunc("GET /provider/earnings", s.logReq(s.session(s.requireRole("provider", "admin")(s.pageProviderEarnings))))
	mux.HandleFunc("GET /provider/profile", s.logReq(s.session(s.requireRole("provider", "admin")(s.pageProviderProfile))))
	mux.HandleFunc("POST /provider/profile", s.logReq(s.session(s.csrfCheck(s.requireRole("provider", "admin")(s.postProviderProfile)))))
	mux.HandleFunc("GET /provider/notifications", s.logReq(s.session(s.requireRole("provider", "admin")(s.pageNotifications))))

	// admin
	mux.HandleFunc("GET /admin", s.logReq(s.session(s.requireRole("admin")(s.pageAdminDashboard))))
	mux.HandleFunc("GET /admin/providers", s.logReq(s.session(s.requireRole("admin")(s.pageAdminProviders))))
	mux.HandleFunc("POST /admin/providers/{id}/review", s.logReq(s.session(s.csrfCheck(s.requireRole("admin")(s.postAdminProviderReview)))))
	mux.HandleFunc("GET /admin/users", s.logReq(s.session(s.requireRole("admin")(s.pageAdminUsers))))
	mux.HandleFunc("POST /admin/users/{id}/status", s.logReq(s.session(s.csrfCheck(s.requireRole("admin")(s.postAdminUserStatus)))))
	mux.HandleFunc("GET /admin/bookings", s.logReq(s.session(s.requireRole("admin")(s.pageAdminBookings))))
	mux.HandleFunc("GET /admin/disputes", s.logReq(s.session(s.requireRole("admin")(s.pageAdminDisputes))))
	mux.HandleFunc("GET /admin/disputes/{id}", s.logReq(s.session(s.requireRole("admin")(s.pageAdminDisputeDetail))))
	mux.HandleFunc("POST /admin/disputes/{id}/resolve", s.logReq(s.session(s.csrfCheck(s.requireRole("admin")(s.postAdminResolveDispute)))))
	mux.HandleFunc("GET /admin/reports", s.logReq(s.session(s.requireRole("admin")(s.pageAdminReports))))
	mux.HandleFunc("POST /admin/reports/{id}/resolve", s.logReq(s.session(s.csrfCheck(s.requireRole("admin")(s.postAdminResolveReport)))))
	mux.HandleFunc("GET /admin/reviews", s.logReq(s.session(s.requireRole("admin")(s.pageAdminReviews))))
	mux.HandleFunc("POST /admin/reviews/{id}/toggle", s.logReq(s.session(s.csrfCheck(s.requireRole("admin")(s.postAdminReviewToggle)))))
	mux.HandleFunc("GET /admin/payouts", s.logReq(s.session(s.requireRole("admin")(s.pageAdminPayouts))))
	mux.HandleFunc("POST /admin/payouts/run", s.logReq(s.session(s.csrfCheck(s.requireRole("admin")(s.postAdminRunPayouts)))))
	mux.HandleFunc("GET /admin/settings", s.logReq(s.session(s.requireRole("admin")(s.pageAdminSettings))))
	mux.HandleFunc("POST /admin/settings", s.logReq(s.session(s.csrfCheck(s.requireRole("admin")(s.postAdminSettings)))))
	mux.HandleFunc("GET /admin/audit", s.logReq(s.session(s.requireRole("admin")(s.pageAdminAudit))))

	return mux
}
