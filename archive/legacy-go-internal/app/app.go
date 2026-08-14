// Package app: business logic — bookings, money flows, payouts, disputes,
// reviews, messaging, notifications. Handlers call App; App owns correctness.
package app

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"glowgo/internal/config"
	"glowgo/internal/money"
	"glowgo/internal/pay"
	"glowgo/internal/store"
)

var (
	ErrForbidden   = errors.New("forbidden")
	ErrNotFound    = errors.New("not found")
	ErrBadRequest  = errors.New("bad request")
	ErrConflict    = errors.New("conflict")
	ErrCardDeclined = errors.New("card declined")
)

type App struct {
	Store *store.Store
	Pay   pay.Gateway
	Cfg   *config.Config
	Now   func() time.Time
}

func New(st *store.Store, g pay.Gateway, cfg *config.Config) *App {
	return &App{Store: st, Pay: g, Cfg: cfg, Now: time.Now}
}

func (a *App) clock() time.Time { return a.Now().UTC() }

func (a *App) parse(t string) (time.Time, error) { return time.Parse(time.RFC3339, t) }

// Setting reads an int setting from the DB (per-call; fine for v1 scale).
func (a *App) Setting(key string, def int) int {
	v, err := a.Store.Setting(key, def)
	if err != nil {
		return def
	}
	return v
}

// Audit writes a hash-chained audit entry (S6: tamper-evident log).
func (a *App) Audit(actorID int64, actorRole, action, targetType string, targetID int64, detail, ip string) {
	var prevHash string
	_ = a.Store.DB.QueryRow(`SELECT COALESCE(hash,'') FROM (SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1)`).Scan(&prevHash)
	row := fmt.Sprintf("%d|%s|%s|%s|%d|%s|%s|%s", actorID, actorRole, action, targetType, targetID, detail, ip, store.Now())
	h := sha256.Sum256([]byte(prevHash + "|" + row))
	_, _ = a.Store.DB.Exec(`INSERT INTO audit_log (actor_id, actor_role, action, target_type, target_id, detail, ip, created_at, prev_hash) VALUES (?,?,?,?,?,?,?,?,?)`,
		actorID, actorRole, action, targetType, targetID, detail, ip, store.Now(), hex.EncodeToString(h[:]))
}

// Notify inserts an in-app notification + email stub log.
func (a *App) Notify(userID int64, kind, title, body, link string) {
	_, _ = a.Store.DB.Exec(`INSERT INTO notifications (user_id, kind, title, body, link, created_at) VALUES (?,?,?,?,?,?)`,
		userID, kind, title, body, link, store.Now())
	if a.Cfg != nil {
		var email string
		_ = a.Store.DB.QueryRow(`SELECT email FROM users WHERE id=?`, userID).Scan(&email)
		log.Printf("[mail:stub] to=%s kind=%s subject=%q", email, kind, title)
	}
}

func (a *App) ledger(tx *sql.Tx, userID *int64, bookingID *int64, kind string, amount money.Cents, memo string) error {
	var u, b any
	if userID == nil {
		u = nil
	} else {
		u = *userID
	}
	if bookingID == nil {
		b = nil
	} else {
		b = *bookingID
	}
	_, err := tx.Exec(`INSERT INTO ledger_entries (user_id, booking_id, kind, amount_cents, memo, created_at) VALUES (?,?,?,?,?,?)`,
		u, b, kind, int64(amount), memo, store.Now())
	return err
}

func (a *App) getGatewayRefFor(tx *sql.Tx, bookingID int64, kind string) (string, error) {
	var ref string
	err := tx.QueryRow(`SELECT gateway_ref FROM payments WHERE booking_id=? AND kind=? AND status='succeeded' ORDER BY id DESC LIMIT 1`,
		bookingID, kind).Scan(&ref)
	return ref, err
}

// --- booking helpers shared across flows ---

func (a *App) bookingTx(tx *sql.Tx, id int64) (*store.Booking, error) {
	return scanBooking(tx.QueryRow(bookingSelect+` WHERE b.id=?`, id))
}

func (a *App) markCancelled(tx *sql.Tx, b *store.Booking, by, reason string) error {
	now := store.Now()
	_, err := tx.Exec(`UPDATE bookings SET status='cancelled', cancelled_by=?, cancel_reason=?, cancelled_at=?, updated_at=? WHERE id=?`,
		by, reason, now, now, b.ID)
	return err
}

// refundDeposit: full refund of the deposit charge, inside the caller's tx.
func (a *App) refundDeposit(ctx context.Context, tx *sql.Tx, b *store.Booking, amount money.Cents, idem string) error {
	ref, err := a.getGatewayRefFor(tx, b.ID, "deposit")
	if err != nil {
		ref = ""
	}
	if amount <= 0 {
		return nil
	}
	// gateway call (simulated is in-memory; stripe idempotent by key)
	_ = a.Pay.Refund(ctx, pay.RefundReq{GatewayRef: ref, AmountCents: amount, IdemKey: idem})
	_, err = tx.Exec(`INSERT INTO payments (booking_id, kind, amount_cents, status, gateway, gateway_ref, idem_key, created_at, updated_at)
		VALUES (?, 'refund', ?, 'succeeded', ?, ?, ?, ?, ?)`,
		b.ID, -int64(amount), a.Pay.Name(), "ref:"+idem, idem, store.Now(), store.Now())
	if err != nil {
		return err
	}
	return a.ledger(tx, &b.ClientID, &b.ID, "refund", amount, "Refund for booking "+b.Ref)
}

func scanBooking(row interface{ Scan(...any) error }) (*store.Booking, error) {
	b := &store.Booking{}
	var cancelledAt, expiresAt, startedAt, completedAt, reviewedAt sql.NullString
	err := row.Scan(&b.ID, &b.Ref, &b.ClientID, &b.ProviderID, &b.ServiceID, &b.AddonIDs, &b.Status,
		&b.ScheduledStart, &b.ScheduledEnd, &b.DurationMinutes, &b.Address, &b.Lat, &b.Lng, &b.Notes, &b.ClientTZ,
		&b.DistanceKm, &b.TravelFeeCents, &b.ServicePriceCents, &b.AddonsPriceCents, &b.SubtotalCents, &b.TotalCents,
		&b.DepositCents, &b.BalanceCents, &b.CommissionCents, &b.ProcessingCents, &b.ProviderShareCents, &b.TipCents,
		&b.CreditAppliedCents, &b.CancelReason, &b.CancelledBy, &cancelledAt, &expiresAt, &startedAt, &completedAt,
		&reviewedAt, &b.BalancePaid, &b.ConfirmCode, &b.BalancePending, &b.CreatedAt, &b.UpdatedAt,
		&b.ClientName, &b.ProviderName, &b.BusinessName, &b.ServiceName, &b.ProviderPhoto, &b.AvgRating, &b.ClientPhone)
	if err != nil {
		return nil, err
	}
	if cancelledAt.Valid {
		b.CancelledAt = &cancelledAt.String
	}
	if expiresAt.Valid {
		b.ExpiresAt = &expiresAt.String
	}
	if startedAt.Valid {
		b.StartedAt = &startedAt.String
	}
	if completedAt.Valid {
		b.CompletedAt = &completedAt.String
	}
	if reviewedAt.Valid {
		b.ReviewedAt = &reviewedAt.String
	}
	return b, nil
}

const bookingSelect = `
SELECT b.id, b.ref, b.client_id, b.provider_id, b.service_id, b.addon_ids, b.status,
 b.scheduled_start, b.scheduled_end, b.duration_minutes, b.address, b.lat, b.lng, b.notes, b.client_tz,
 b.distance_km, b.travel_fee_cents, b.service_price_cents, b.addons_price_cents, b.subtotal_cents, b.total_cents,
 b.deposit_cents, b.balance_cents, b.commission_cents, b.processing_cents, b.provider_share_cents, b.tip_cents,
 b.credit_applied_cents, b.cancel_reason, b.cancelled_by, b.cancelled_at, b.expires_at, b.started_at, b.completed_at,
 b.reviewed_at, b.balance_paid, b.confirm_code, b.balance_pending, b.created_at, b.updated_at,
 COALESCE(cu.name,''), COALESCE(pu.name,''), COALESCE(pp.business_name,''), COALESCE(sv.name,''),
 COALESCE(pp.photo_url,''), COALESCE(pp.avg_rating,0), COALESCE(cu.phone,'')
FROM bookings b
JOIN users cu ON cu.id=b.client_id
JOIN users pu ON pu.id=b.provider_id
LEFT JOIN provider_profiles pp ON pp.user_id=b.provider_id
LEFT JOIN services sv ON sv.id=b.service_id`

// MailStub path helper
func (a *App) dataDir() string {
	dir := a.Cfg.DataDir
	if dir == "" {
		dir = "./data"
	}
	_ = os.MkdirAll(dir, 0o755)
	return dir
}

func (a *App) LogFile(name string) string { return filepath.Join(a.dataDir(), name) }

func (a *App) fmtErr(err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%w", err)
}
