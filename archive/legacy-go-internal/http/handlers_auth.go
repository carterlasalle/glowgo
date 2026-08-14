package http

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"glowgo/internal/app"
	"glowgo/internal/auth"
	"glowgo/internal/store"
)

// --- landing ---

type landingData struct {
	Providers int
	Bookings  int
	Reviews   int
}

func (s *Server) pageLanding(w http.ResponseWriter, r *http.Request) {
	d := landingData{}
	_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM provider_profiles WHERE status='approved'`).Scan(&d.Providers)
	_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM bookings WHERE status IN ('completed','reviewed','no_show')`).Scan(&d.Bookings)
	_ = s.Store.DB.QueryRow(`SELECT COUNT(*) FROM reviews`).Scan(&d.Reviews)
	s.render(w, r, "landing.html", d)
}

// --- signup / login / logout ---

func (s *Server) pageSignup(w http.ResponseWriter, r *http.Request) {
	if CurrentUser(r) != nil {
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	role := r.URL.Query().Get("role")
	if role != "provider" {
		role = "client"
	}
	next := r.URL.Query().Get("next")
	if next == "" {
		next = "/app"
	}
	s.render(w, r, "signup.html", map[string]any{"Next": next, "Role": role})
}

func (s *Server) postSignup(w http.ResponseWriter, r *http.Request) {
	if !s.authRL.Allow("signup:" + auth.ClientIP(r)) {
		http.Error(w, "Too many attempts. Try again later.", http.StatusTooManyRequests)
		return
	}
	name := strings.TrimSpace(r.FormValue("name"))
	email := strings.ToLower(strings.TrimSpace(r.FormValue("email")))
	password := r.FormValue("password")
	role := r.FormValue("role")
	age := r.FormValue("age_confirm")
	ref := strings.TrimSpace(r.FormValue("ref"))

	if name == "" || email == "" || password == "" {
		s.flash(w, "Please fill in all fields.")
		http.Redirect(w, r, "/signup", http.StatusSeeOther)
		return
	}
	if age != "1" {
		s.flash(w, "You must confirm you are 18 or older to use GlowGo.")
		http.Redirect(w, r, "/signup", http.StatusSeeOther)
		return
	}
	if role != "client" && role != "provider" {
		role = "client"
	}
	if err := auth.VerifyPasswordPolicy(password); err != nil {
		s.flash(w, err.Error())
		http.Redirect(w, r, "/signup", http.StatusSeeOther)
		return
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	now := store.Now()
	res, err := s.Store.DB.Exec(`INSERT INTO users (email, phone, password_hash, name, role, status, age_confirmed, created_at, updated_at)
		VALUES (?, '', ?, ?, ?, 'active', 1, ?, ?)`, email, hash, name, role, now, now)
	if err != nil {
		s.flash(w, "That email is already registered. Try logging in.")
		http.Redirect(w, r, "/signup", http.StatusSeeOther)
		return
	}
	userID, _ := res.LastInsertId()
	if role == "client" {
		code := genReferralCode()
		if _, err := s.Store.DB.Exec(`INSERT INTO client_profiles (user_id, referral_code, created_at, updated_at) VALUES (?,?,?,?)`,
			userID, code, now, now); err != nil {
			s.fail(w, r, err)
			return
		}
		if ref != "" {
			// validate referral code
			var referrerID int64
			err := s.Store.DB.QueryRow(`SELECT user_id FROM client_profiles WHERE referral_code=?`, strings.ToUpper(ref)).Scan(&referrerID)
			if err == nil && referrerID != userID {
				_, _ = s.Store.DB.Exec(`UPDATE client_profiles SET referred_by=? WHERE user_id=?`, strings.ToUpper(ref), userID)
				_, _ = s.Store.DB.Exec(`INSERT INTO referrals (code, referrer_id, referred_user_id, status, created_at) VALUES (?,?,?, 'pending', ?)`,
					strings.ToUpper(ref), referrerID, userID, now)
			}
		}
	} else {
		if _, err := s.Store.DB.Exec(`INSERT INTO provider_profiles (user_id, created_at, updated_at) VALUES (?,?,?)`,
			userID, now, now); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	_ = s.createSession(w, r, userID)
	s.flash(w, "Welcome to GlowGo!")
	http.Redirect(w, r, s.postSignupRedirect(role), http.StatusSeeOther)
}

func (s *Server) postSignupRedirect(role string) string {
	if role == "provider" {
		return "/provider/application"
	}
	return "/app"
}

func genReferralCode() string {
	const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	b := make([]byte, 6)
	for i := range b {
		b[i] = chars[int(time.Now().UnixNano()+int64(i)*7919)%len(chars)]
	}
	return string(b)
}

func (s *Server) createSession(w http.ResponseWriter, r *http.Request, userID int64) error {
	tok := auth.NewToken()
	h := auth.HashToken(tok)
	exp := time.Now().Add(30 * 24 * time.Hour).UTC().Format(time.RFC3339)
	_, err := s.Store.DB.Exec(`INSERT INTO sessions (token_hash, user_id, expires_at, ip, created_at) VALUES (?,?,?,?,?)`,
		h, userID, exp, auth.ClientIP(r), store.Now())
	if err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{Name: "gg_session", Value: tok, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: 30 * 24 * 3600})
	return nil
}

func (s *Server) pageLogin(w http.ResponseWriter, r *http.Request) {
	if CurrentUser(r) != nil {
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	next := r.URL.Query().Get("next")
	if next == "" {
		next = "/"
	}
	s.render(w, r, "login.html", next)
}

func (s *Server) postLogin(w http.ResponseWriter, r *http.Request) {
	ip := auth.ClientIP(r)
	if !s.authRL.Allow("login:" + ip) {
		http.Error(w, "Too many attempts. Try again later.", http.StatusTooManyRequests)
		return
	}
	email := strings.ToLower(strings.TrimSpace(r.FormValue("email")))
	password := r.FormValue("password")
	u, err := s.Store.UserByEmail(email)
	if err != nil {
		s.flash(w, "Invalid email or password.")
		http.Redirect(w, r, "/login", http.StatusSeeOther)
		return
	}
	if u.Status != "active" {
		s.flash(w, "This account has been suspended. Contact support.")
		http.Redirect(w, r, "/login", http.StatusSeeOther)
		return
	}
	if !auth.CheckPassword(u.PasswordHash, password) {
		s.flash(w, "Invalid email or password.")
		http.Redirect(w, r, "/login", http.StatusSeeOther)
		return
	}
	_ = s.createSession(w, r, u.ID)
	s.redirectNext(w, r, "/")
}

func (s *Server) postLogout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie("gg_session"); err == nil {
		_, _ = s.Store.DB.Exec(`DELETE FROM sessions WHERE token_hash=?`, auth.HashToken(c.Value))
	}
	http.SetCookie(w, &http.Cookie{Name: "gg_session", Value: "", MaxAge: -1, Path: "/"})
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

// --- public provider profile ---

func (s *Server) pageProviderPublic(w http.ResponseWriter, r *http.Request) {
	id := pathInt(r, "id")
	pp, err := s.Store.ProviderProfile(id)
	if err != nil || pp.Status != "approved" {
		http.NotFound(w, r)
		return
	}
	services, _ := s.Store.Services(id)
	addons, _ := s.Store.Addons(id)
	reviews, _ := s.Store.ReviewsForProvider(id)
	user, _ := s.Store.UserByID(id)
	s.render(w, r, "provider_public.html", map[string]any{
		"Profile": pp, "Services": services, "Addons": addons, "Reviews": reviews, "User": user,
		"Viewer": CurrentUser(r),
	})
}

func pathInt(r *http.Request, name string) int64 {
	var v int64
	_ = sscanf(r.PathValue(name), &v)
	return v
}

var _ = sql.ErrNoRows
var _ = errors.Is
var _ = app.ErrNotFound
