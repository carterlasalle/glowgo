// GlowGo — mobile spray tan marketplace. Single static binary.
package main

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"os"
	"time"
	_ "time/tzdata" // embed tz database so provider-local scheduling works in any container

	"glowgo/internal/app"
	"glowgo/internal/auth"
	"glowgo/internal/config"
	httpsrv "glowgo/internal/http"
	"glowgo/internal/pay"
	"glowgo/internal/store"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "seed":
			runSeed(cfg)
			return
		case "version":
			log.Println("GlowGo 1.0.0")
			return
		}
	}

	db, err := store.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("db: %v", err)
	}
	defer db.Close()
	st := store.New(db)

	var gateway pay.Gateway
	if cfg.StripeKey != "" {
		gateway = pay.NewStripe(cfg.StripeKey)
		log.Println("[pay] using Stripe gateway (test mode)")
	} else {
		gateway = pay.NewSimulated()
		log.Println("[pay] using SIMULATED gateway (set GLOWGO_STRIPE_SECRET_KEY for real charges)")
	}

	appl := app.New(st, gateway, cfg)
	ensureAdmin(appl, cfg)

	srv, err := httpsrv.New(appl, st, cfg)
	if err != nil {
		log.Fatalf("server: %v", err)
	}

	// background job: expire unaccepted bookings
	go func() {
		for {
			time.Sleep(30 * time.Second)
			n, err := appl.ExpireRequested(context.Background())
			if err != nil {
				log.Printf("[expire] %v", err)
			} else if n > 0 {
				log.Printf("[expire] %d booking(s) expired", n)
			}
		}
	}()

	log.Printf("GlowGo listening on %s", cfg.Addr)
	log.Printf("Admin login: %s (see GLOWGO_ADMIN_PASSWORD)", cfg.AdminEmail)
	if err := http.ListenAndServe(cfg.Addr, srv.Routes()); err != nil {
		log.Fatal(err)
	}
}

func ensureAdmin(a *app.App, cfg *config.Config) {
	var n int
	_ = a.Store.DB.QueryRow(`SELECT COUNT(*) FROM users WHERE role='admin'`).Scan(&n)
	if n > 0 {
		return
	}
	hash, err := authHash(cfg.AdminPassword)
	if err != nil {
		log.Fatalf("admin hash: %v", err)
	}
	now := store.Now()
	_, err = a.Store.DB.Exec(`INSERT INTO users (email, phone, password_hash, name, role, status, age_confirmed, created_at, updated_at)
		VALUES (?, '', ?, 'GlowGo Ops', 'admin', 'active', 1, ?, ?)`, cfg.AdminEmail, hash, now, now)
	if err != nil {
		log.Fatalf("admin create: %v", err)
	}
	log.Printf("[seed] admin created: %s", cfg.AdminEmail)
}

func authHash(pw string) (string, error) { return auth.HashPassword(pw) }

var _ = sql.ErrNoRows
