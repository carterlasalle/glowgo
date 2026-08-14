package app

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"glowgo/internal/money"
	"glowgo/internal/store"
)

// --- Reviews ---

var flaggedWords = []string{"scam", "fraud", "fake", "ripoff", "refund"}

func (a *App) CreateReview(clientID, bookingID int64, rating int, title, body string, tags []string) error {
	if rating < 1 || rating > 5 {
		return ErrBadRequest
	}
	b, err := a.booking(bookingID)
	if err != nil {
		return ErrNotFound
	}
	if b.ClientID != clientID {
		return ErrForbidden
	}
	if b.Status != "completed" {
		return ErrConflict
	}
	tagsJSON, _ := jsonMarshal(tags)
	flagged := 0
	if rating == 1 {
		low := strings.ToLower(title + " " + body)
		for _, w := range flaggedWords {
			if strings.Contains(low, w) {
				flagged = 1
				break
			}
		}
	}
	return a.Store.WithTx(func(tx *sql.Tx) error {
		now := store.Now()
		if _, err := tx.Exec(`INSERT INTO reviews (booking_id, client_id, provider_id, rating, title, body, tags, flagged, created_at)
			VALUES (?,?,?,?,?,?,?,?,?)`, bookingID, clientID, b.ProviderID, rating, title, body, tagsJSON, flagged, now); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE bookings SET status='reviewed', reviewed_at=? WHERE id=?`, now, bookingID); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE provider_profiles SET
			avg_rating = ((avg_rating * rating_count) + ?) / (rating_count + 1),
			rating_count = rating_count + 1,
			booking_count = booking_count + 1,
			updated_at = ? WHERE user_id=?`,
			rating, now, b.ProviderID); err != nil {
			return err
		}
		return nil
	})
}

func (a *App) ReplyToReview(providerID, reviewID int64, reply string) error {
	if strings.TrimSpace(reply) == "" {
		return ErrBadRequest
	}
	var pid int64
	err := a.Store.DB.QueryRow(`SELECT provider_id FROM reviews WHERE id=?`, reviewID).Scan(&pid)
	if err != nil {
		return ErrNotFound
	}
	if pid != providerID {
		return ErrForbidden
	}
	_, err = a.Store.DB.Exec(`UPDATE reviews SET reply=?, reply_at=? WHERE id=? AND reply=''`, reply, store.Now(), reviewID)
	if err != nil {
		return err
	}
	// one reply only: if reply already set, no-op success
	return nil
}

func (a *App) ModerationToggleReview(adminID int64, reviewID int64, status string) error {
	if status != "visible" && status != "hidden" {
		return ErrBadRequest
	}
	_, err := a.Store.DB.Exec(`UPDATE reviews SET status=? WHERE id=?`, status, reviewID)
	if err != nil {
		return err
	}
	a.Audit(adminID, "admin", "review_moderate", "review", reviewID, "status="+status, "")
	return nil
}

// --- Messaging (booking-scoped) ---

func (a *App) SendMessage(userID, bookingID int64, body string) error {
	body = strings.TrimSpace(body)
	if body == "" || len(body) > 2000 {
		return ErrBadRequest
	}
	b, err := a.booking(bookingID)
	if err != nil {
		return ErrNotFound
	}
	if b.ClientID != userID && b.ProviderID != userID {
		return ErrForbidden
	}
	if b.Status == "cancelled" || b.Status == "refunded" {
		return ErrConflict
	}
	_, err = a.Store.DB.Exec(`INSERT INTO messages (booking_id, sender_id, kind, body, created_at) VALUES (?,?, 'text', ?, ?)`,
		bookingID, userID, body, store.Now())
	if err != nil {
		return err
	}
	var other int64
	if b.ClientID == userID {
		other = b.ProviderID
	} else {
		other = b.ClientID
	}
	a.Notify(other, "message", "New message", truncate(body, 80), fmt.Sprintf("/bookings/%d", bookingID))
	return nil
}

func truncate(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n]) + "…"
}

// --- Reports ---

func (a *App) CreateReport(reporterID int64, in ReportInput) error {
	if in.TargetType == "" || in.TargetID == 0 || in.Reason == "" {
		return ErrBadRequest
	}
	_, err := a.Store.DB.Exec(`INSERT INTO reports (reporter_id, booking_id, provider_id, target_type, target_id, reason, details, status, created_at)
		VALUES (?,?,?,?,?,?,?, 'open', ?)`,
		in.ReporterID, in.BookingID, in.ProviderID, in.TargetType, in.TargetID, in.Reason, in.Details, store.Now())
	return err
}

type ReportInput struct {
	ReporterID int64
	BookingID  *int64
	ProviderID *int64
	TargetType string
	TargetID   int64
	Reason     string
	Details    string
}

func (a *App) ResolveReport(adminID, reportID int64, resolution string) error {
	if resolution != "resolved" && resolution != "dismissed" {
		return ErrBadRequest
	}
	_, err := a.Store.DB.Exec(`UPDATE reports SET status=?, resolution=?, resolved_at=? WHERE id=? AND status='open'`,
		resolution, "handled by admin", store.Now(), reportID)
	if err != nil {
		return err
	}
	a.Audit(adminID, "admin", "report_resolve", "report", reportID, "resolution="+resolution, "")
	return nil
}

// --- Favorites ---

func (a *App) ToggleFavorite(clientID, providerID int64) (bool, error) {
	var exists int
	_ = a.Store.DB.QueryRow(`SELECT COUNT(*) FROM favorites WHERE client_id=? AND provider_id=?`, clientID, providerID).Scan(&exists)
	if exists > 0 {
		_, err := a.Store.DB.Exec(`DELETE FROM favorites WHERE client_id=? AND provider_id=?`, clientID, providerID)
		return false, err
	}
	_, err := a.Store.DB.Exec(`INSERT INTO favorites (client_id, provider_id, created_at) VALUES (?,?,?)`,
		clientID, providerID, store.Now())
	return true, err
}

// --- Referrals ---

func (a *App) rewardReferralIfFirst(clientID int64) error {
	// referred client completing their first booking: reward both sides
	var refs []store.Referral
	rows, err := a.Store.DB.Query(`SELECT r.id, r.code, r.referrer_id, r.referred_user_id, r.status FROM referrals r
		JOIN client_profiles c ON c.user_id = r.referred_user_id
		WHERE r.referred_user_id=? AND r.status='pending'`, clientID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var r store.Referral
		if err := rows.Scan(&r.ID, &r.Code, &r.ReferrerID, &r.ReferredUserID, &r.Status); err != nil {
			return err
		}
		refs = append(refs, r)
	}
	credit := a.Setting("referral_credit_cents", 1000)
	for _, r := range refs {
		err := a.Store.WithTx(func(tx *sql.Tx) error {
			var cnt int
			if err := tx.QueryRow(`SELECT COUNT(*) FROM bookings WHERE client_id=? AND status IN ('completed','reviewed','no_show')`, clientID).Scan(&cnt); err != nil {
				return err
			}
			if cnt > 1 {
				return nil
			}
			now := store.Now()
			if _, err := tx.Exec(`UPDATE referrals SET status='rewarded', rewarded_at=? WHERE id=?`, now, r.ID); err != nil {
				return err
			}
			for _, uid := range []int64{r.ReferrerID, clientID} {
				if _, err := tx.Exec(`UPDATE client_profiles SET credit_cents = credit_cents + ?, updated_at=? WHERE user_id=?`,
					credit, now, uid); err != nil {
					return err
				}
				if err := a.ledger(tx, &uid, nil, "referral", money.Cents(credit), "Referral reward"); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		a.Notify(r.ReferrerID, "referral", "Referral reward", "You earned a $10 GlowGo credit — your friend's first tan is done!", "/profile")
	}
	return nil
}

// --- Notifications ---

func (a *App) MarkNotificationsRead(userID int64) error {
	_, err := a.Store.DB.Exec(`UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL`, store.Now(), userID)
	return err
}

func (a *App) UnreadCount(userID int64) int {
	var n int
	_ = a.Store.DB.QueryRow(`SELECT COUNT(*) FROM notifications WHERE user_id=? AND read_at IS NULL`, userID).Scan(&n)
	return n
}

// --- availability management ---

func (a *App) SetWeeklyRule(providerID int64, dow, startMin, endMin int) error {
	if dow < 0 || dow > 6 || startMin < 0 || endMin > 1440 || endMin <= startMin {
		return ErrBadRequest
	}
	_, err := a.Store.DB.Exec(`INSERT INTO availability_rules (provider_id, dow, start_minute, end_minute, active) VALUES (?,?,?,?,1)
		ON CONFLICT(provider_id, dow) DO UPDATE SET start_minute=excluded.start_minute, end_minute=excluded.end_minute, active=1`,
		providerID, dow, startMin, endMin)
	return err
}

func (a *App) RemoveWeeklyRule(providerID int64, dow int) error {
	_, err := a.Store.DB.Exec(`UPDATE availability_rules SET active=0 WHERE provider_id=? AND dow=?`, providerID, dow)
	return err
}

func (a *App) SetOverride(providerID int64, date string, kind string, startMin, endMin *int) error {
	if kind != "open" && kind != "blocked" {
		return ErrBadRequest
	}
	if _, err := time.Parse("2006-01-02", date); err != nil {
		return ErrBadRequest
	}
	if kind == "blocked" {
		// reject if it overlaps existing non-cancelled bookings
		rows, err := a.Store.DB.Query(`SELECT id, scheduled_start, scheduled_end FROM bookings
			WHERE provider_id=? AND status IN ('requested','confirmed','in_progress')`, providerID)
		if err != nil {
			return err
		}
		defer rows.Close()
		var clash []int64
		for rows.Next() {
			var id int64
			var s, e string
			if err := rows.Scan(&id, &s, &e); err != nil {
				return err
			}
			loc := time.UTC
			if t, err := time.Parse(time.RFC3339, s); err == nil {
				loc = t.Location()
			}
			dayStart, _ := time.Parse("2006-01-02", date)
			dayStart = time.Date(dayStart.Year(), dayStart.Month(), dayStart.Day(), 0, 0, 0, 0, loc)
			bs := dayStart.Add(time.Duration(deref(startMin, 0)) * time.Minute)
			be := dayStart.Add(time.Duration(deref(endMin, 1440)) * time.Minute)
			es, _ := time.Parse(time.RFC3339, s)
			ee, _ := time.Parse(time.RFC3339, e)
			if es.Before(be) && ee.After(bs) {
				clash = append(clash, id)
			}
		}
		if len(clash) > 0 {
			return fmt.Errorf("cannot block: %d existing booking(s) fall in this window; cancel them first", len(clash))
		}
	}
	_, err := a.Store.DB.Exec(`INSERT INTO avail_overrides (provider_id, date, kind, start_minute, end_minute) VALUES (?,?,?,?,?)
		ON CONFLICT(provider_id, date) DO UPDATE SET kind=excluded.kind, start_minute=excluded.start_minute, end_minute=excluded.end_minute`,
		providerID, date, kind, startMin, endMin)
	return err
}

func deref(p *int, def int) int {
	if p == nil {
		return def
	}
	return *p
}

func (a *App) RemoveOverride(providerID int64, overrideID int64) error {
	_, err := a.Store.DB.Exec(`DELETE FROM avail_overrides WHERE id=? AND provider_id=?`, overrideID, providerID)
	return err
}

// ListBookingsByClient / provider queries are in store.
var _ = context.Background
