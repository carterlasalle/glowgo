// Package config loads all runtime configuration from the environment.
package config

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"os"
	"strconv"
)

type Config struct {
	Addr          string // listen address
	DBPath        string
	Mode          string // dev | prod
	Secret        string // session signing secret (hex, 32+ bytes)
	AdminEmail    string
	AdminPassword string
	StripeKey     string // optional; empty => simulated gateway
	DataDir       string // uploads
	BaseURL       string // for links in notifications/emails
}

func Getenv(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func GetenvInt(key string, def int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return def
}

func Load() (*Config, error) {
	c := &Config{
		Addr:          Getenv("GLOWGO_ADDR", ":8090"),
		DBPath:        Getenv("GLOWGO_DB", "glowgo.db"),
		Mode:          Getenv("GLOWGO_MODE", "dev"),
		Secret:        os.Getenv("GLOWGO_SECRET"),
		AdminEmail:    Getenv("GLOWGO_ADMIN_EMAIL", "admin@glowgo.app"),
		AdminPassword: Getenv("GLOWGO_ADMIN_PASSWORD", ""),
		StripeKey:     os.Getenv("GLOWGO_STRIPE_SECRET_KEY"),
		DataDir:       Getenv("GLOWGO_DATA_DIR", "./data"),
		BaseURL:       Getenv("GLOWGO_BASE_URL", "http://localhost:8090"),
	}
	if len(c.Secret) < 32 {
		buf := make([]byte, 32)
		if _, err := rand.Read(buf); err != nil {
			return nil, err
		}
		c.Secret = hex.EncodeToString(buf)
		fmt.Fprintln(os.Stderr, "[warn] GLOWGO_SECRET not set — generated ephemeral session secret (sessions invalidate on restart)")
	}
	if c.AdminPassword == "" {
		c.AdminPassword = "Admin!23456"
		fmt.Fprintln(os.Stderr, "[warn] GLOWGO_ADMIN_PASSWORD not set — using default admin password Admin!23456")
	}
	return c, nil
}
