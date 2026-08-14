// Package http: web server — routes, middleware, rendering.
package http

import (
	"context"
	"embed"
	"encoding/json"
	"fmt"
	"html/template"
	"log"
	"net/http"
	"strings"
	"time"

	"glowgo/internal/app"
	"glowgo/internal/auth"
	"glowgo/internal/config"
	"glowgo/internal/money"
	"glowgo/internal/store"
)

//go:embed templates/*.html templates/partials/*.html templates/client/*.html templates/provider/*.html templates/admin/*.html
var templateFS embed.FS
type Server struct {
	App   *app.App
	Store *store.Store
	Cfg   *config.Config
	tmpl  *template.Template
	csrf  string
	authRL *auth.RateLimiter
	bookRL *auth.RateLimiter
	msgRL  *auth.RateLimiter
}

func New(a *app.App, st *store.Store, cfg *config.Config) (*Server, error) {
	s := &Server{
		App: a, Store: st, Cfg: cfg,
		csrf:   cfg.Secret,
		authRL: auth.NewRateLimiter(5, time.Minute),
		bookRL: auth.NewRateLimiter(10, time.Hour),
		msgRL:  auth.NewRateLimiter(20, time.Minute),
	}
	tmpl, err := template.New("root").Funcs(templateFuncs()).ParseFS(templateFS,
		"templates/*.html",
		"templates/partials/*.html",
		"templates/client/*.html",
		"templates/provider/*.html",
		"templates/admin/*.html",
	)
	if err != nil {
		return nil, err
	}
	s.tmpl = tmpl
	return s, nil
}

func templateFuncs() template.FuncMap {
	return template.FuncMap{
		"money":  func(c int64) string { return money.Cents(c).Format() },
		"moneyC": func(c money.Cents) string { return c.Format() },
		"ftime": func(ts, tz string) string {
			if ts == "" {
				return ""
			}
			t, err := time.Parse(time.RFC3339, ts)
			if err != nil {
				return ts
			}
			loc := tzLoc(tz)
			return t.In(loc).Format("Mon Jan 2 · 3:04 PM")
		},
		"fdate": func(ts, tz string) string {
			if ts == "" {
				return ""
			}
			t, err := time.Parse(time.RFC3339, ts)
			if err != nil {
				return ts
			}
			return t.In(tzLoc(tz)).Format("Mon, Jan 2 2006")
		},
		"fday": func(ts, tz string) string {
			t, err := time.Parse(time.RFC3339, ts)
			if err != nil {
				return ts
			}
			return t.In(tzLoc(tz)).Format("Jan 2")
		},
		"ftimeShort": func(ts, tz string) string {
			t, err := time.Parse(time.RFC3339, ts)
			if err != nil {
				return ts
			}
			return t.In(tzLoc(tz)).Format("3:04 PM")
		},
		"stars": func(rating float64) template.HTML {
			n := int(rating + 0.5)
			if n > 5 {
				n = 5
			}
			return template.HTML(strings.Repeat("★", n) + strings.Repeat("☆", 5-n))
		},
		"add":  func(a, b int) int { return a + b },
		"sub":  func(a, b int) int { return a - b },
		"json": func(v any) template.JS {
			b, _ := json.Marshal(v)
			return template.JS(b)
		},
		"upper": strings.ToUpper,
		"now": func() string { return time.Now().UTC().Format(time.RFC3339) },
		"minToTime": func(min int) string {
			return fmt.Sprintf("%02d:%02d", min/60, min%60)
		},
		"seq": func(n int) []int {
			out := make([]int, 0, n)
			for i := 1; i <= n; i++ {
				out = append(out, i)
			}
			return out
		},
		"tagOptions": func() []string {
			return []string{"even color", "on time", "great prep", "professional", "long lasting", "natural look"}
		},
		"tipOptions": func() []int64 {
			return []int64{500, 1000, 1500, 2000}
		},
		"skinColor": func(s string) string {
			colors := []string{"#F6E7D3", "#EBCBA8", "#DCA87F", "#C98B5F", "#B06F45", "#8F5636", "#6F4227", "#5A3420", "#4A2A1A", "#3C2114"}
			i := atoiSafe(s)
			if i < 1 || i > 10 {
				i = 3
			}
			return colors[i-1]
		},
		"skinName": func(s string) string {
			names := []string{"Porcelain", "Fair", "Light", "Light-Medium", "Medium", "Tan", "Deep Tan", "Rich", "Deep", "Espresso"}
			i := atoiSafe(s)
			if i < 1 || i > 10 {
				i = 3
			}
			return names[i-1]
		},
		"glowLevels": func() []string {
			return []string{"natural", "subtle", "radiant", "bronzed", "deep"}
		},
		"statusLabel": func(s string) string {
			switch s {
			case "requested":
				return "Awaiting confirmation"
			case "confirmed":
				return "Confirmed"
			case "in_progress":
				return "In progress"
			case "completed":
				return "Completed"
			case "reviewed":
				return "Reviewed"
			case "cancelled":
				return "Cancelled"
			case "no_show":
				return "No-show"
			case "disputed":
				return "Disputed"
			case "refunded":
				return "Refunded"
			}
			return s
		},
		"statusClass": func(s string) string {
			m := map[string]string{
				"requested": "pill-warn", "confirmed": "pill-ok", "in_progress": "pill-ok",
				"completed": "pill-ok", "reviewed": "pill-muted", "cancelled": "pill-danger",
				"no_show": "pill-danger", "disputed": "pill-warn", "refunded": "pill-muted",
				"pending": "pill-warn", "approved": "pill-ok", "rejected": "pill-danger",
				"suspended": "pill-danger", "visible": "pill-ok", "hidden": "pill-muted",
				"open": "pill-warn", "resolved": "pill-ok", "dismissed": "pill-muted",
				"paid": "pill-ok",
			}
			if v, ok := m[s]; ok {
				return v
			}
			return "pill-muted"
		},
	}
}

func tzLoc(tz string) *time.Location {
	if tz == "" {
		return time.UTC
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		return time.UTC
	}
	return loc
}

func atoiSafe(s string) int {
	n := 0
	for _, r := range s {
		if r < '0' || r > '9' {
			return 0
		}
		n = n*10 + int(r-'0')
	}
	return n
}

// --- context helpers ---

type ctxKey int

const (
	ckUser ctxKey = iota
	ckTZ
)

func withUser(r *http.Request, u *store.User) *http.Request {
	return r.WithContext(context.WithValue(r.Context(), ckUser, u))
}

func CurrentUser(r *http.Request) *store.User {
	u, _ := r.Context().Value(ckUser).(*store.User)
	return u
}

func clientTZ(r *http.Request) string {
	if c, err := r.Cookie("gg_tz"); err == nil && c.Value != "" {
		return c.Value
	}
	return "America/New_York"
}

func (s *Server) tz(r *http.Request) string { return clientTZ(r) }

// --- middleware ---

func (s *Server) session(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("gg_session")
		if err != nil || c.Value == "" {
			next(w, r)
			return
		}
		h := auth.HashToken(c.Value)
		var userID int64
		var expires string
		err = s.Store.DB.QueryRow(`SELECT user_id, expires_at FROM sessions WHERE token_hash=?`, h).Scan(&userID, &expires)
		if err != nil {
			next(w, r)
			return
		}
		if t, err := time.Parse(time.RFC3339, expires); err != nil || time.Now().After(t) {
			next(w, r)
			return
		}
		u, err := s.Store.UserByID(userID)
		if err != nil || u.Status != "active" {
			next(w, r)
			return
		}
		next(w, withUser(r, u))
	}
}

func (s *Server) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if CurrentUser(r) == nil {
			http.Redirect(w, r, "/login?next="+r.URL.Path, http.StatusSeeOther)
			return
		}
		next(w, r)
	}
}

func (s *Server) requireRole(roles ...string) func(http.HandlerFunc) http.HandlerFunc {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			u := CurrentUser(r)
			if u == nil {
				http.Redirect(w, r, "/login?next="+r.URL.Path, http.StatusSeeOther)
				return
			}
			ok := false
			for _, role := range roles {
				if u.Role == role {
					ok = true
					break
				}
			}
			if !ok {
				http.Error(w, "Forbidden", http.StatusForbidden)
				return
			}
			next(w, r)
		}
	}
}

func (s *Server) csrfCheck(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost || r.Method == http.MethodDelete || r.Method == http.MethodPatch || r.Method == http.MethodPut {
			tok := r.FormValue("csrf")
			if !auth.ValidCSRF(tok, s.csrf) {
				http.Error(w, "Invalid CSRF token", http.StatusForbidden)
				return
			}
		}
		next(w, r)
	}
}

func (s *Server) logReq(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next(w, r)
		log.Printf("%s %s %s (%s)", auth.ClientIP(r), r.Method, r.URL.Path, time.Since(start).Round(time.Millisecond))
	}
}

// --- rendering ---

type pageData struct {
	User        *store.User
	CSRF        string
	TZ          string
	Flash       string
	FlashType   string
	Title       string
	Data        any
	UnreadCount int
	Mode        string
}

func (s *Server) render(w http.ResponseWriter, r *http.Request, page string, data any) {
	pd := pageData{User: CurrentUser(r), CSRF: auth.NewCSRFToken(s.csrf), TZ: s.tz(r), Title: "GlowGo", Data: data, Mode: s.Cfg.Mode}
	if pd.User != nil {
		pd.UnreadCount = s.App.UnreadCount(pd.User.ID)
	}
	if fc, err := r.Cookie("gg_flash"); err == nil {
		pd.Flash = fc.Value
		http.SetCookie(w, &http.Cookie{Name: "gg_flash", Value: "", MaxAge: -1, Path: "/"})
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	if err := s.tmpl.ExecuteTemplate(w, page, pd); err != nil {
		log.Printf("[render] %s: %v", page, err)
		http.Error(w, "render error", http.StatusInternalServerError)
	}
}

func (s *Server) flash(w http.ResponseWriter, msg string) {
	http.SetCookie(w, &http.Cookie{Name: "gg_flash", Value: msg, MaxAge: 30, Path: "/"})
}

func (s *Server) fail(w http.ResponseWriter, r *http.Request, err error) {
	code := http.StatusBadRequest
	switch err {
	case app.ErrForbidden:
		code = http.StatusForbidden
	case app.ErrNotFound:
		code = http.StatusNotFound
	case app.ErrCardDeclined:
		code = http.StatusPaymentRequired
	}
	log.Printf("[fail] %s: %v", r.URL.Path, err)
	http.Error(w, err.Error(), code)
}

func (s *Server) redirectNext(w http.ResponseWriter, r *http.Request, def string) {
	next := r.FormValue("next")
	if next == "" || !strings.HasPrefix(next, "/") || strings.HasPrefix(next, "//") {
		next = def
	}
	http.Redirect(w, r, next, http.StatusSeeOther)
}

var _ = fmt.Sprintf
