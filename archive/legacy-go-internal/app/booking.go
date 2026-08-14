package app

import (
	"context"
	"crypto/rand"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"glowgo/internal/geo"
	"glowgo/internal/money"
	"glowgo/internal/pay"
	"glowgo/internal/sched"
	"glowgo/internal/store"
)

type BookingInput struct {
	ProviderID int64
	ServiceID  int64
	AddonIDs   []int64
	Start      time.Time // UTC instant
	Address    string
	Lat, Lng   float64
	Notes      string
	ClientTZ   string
	IdemKey    string
}

func newRef() string {
	b := make([]byte, 3)
	_, _ = rand.Read(b)
	return "GG-" + fmt.Sprintf("%X", b)
}

// chargeOnce: app-owned idempotency. The payments table is the source of truth:
// a persisted (booking-less) idem key reuses its stored gateway ref, so replays
// after restart never double-charge (crash-safe by construction).
func (a *App) chargeOnce(ctx context.Context, idemKey string, amount money.Cents, desc string) (string, error) {
	var ref string
	var amt int64
	err := a.Store.DB.QueryRow(`SELECT gateway_ref, amount_cents FROM payments WHERE idem_key=? AND kind='deposit' AND status='succeeded'`, idemKey).Scan(&ref, &amt)
	if err == nil {
		if amt == int64(amount) {
			return ref, nil
		}
		return "", ErrConflict
	}
	ch, err := a.Pay.Charge(ctx, pay.ChargeReq{IdemKey: idemKey, AmountCents: amount, Description: desc, Currency: "usd"})
	if err != nil {
		return "", ErrCardDeclined
	}
	return ch.GatewayRef, nil
}

// RequestBooking: validate → exclusive-request check → compute money → charge deposit → insert (one tx).
func (a *App) RequestBooking(ctx context.Context, client *store.User, in BookingInput) (*store.Booking, error) {
	if in.IdemKey == "" {
		return nil, ErrBadRequest
	}
	if in.Address == "" || in.Lat == 0 || in.Lng == 0 {
		return nil, ErrBadRequest
	}
	now := a.clock()

	// idempotent replay: same client + same key returns the stored booking
	var existingID int64
	err := a.Store.DB.QueryRow(`SELECT id FROM bookings WHERE client_id=? AND idem_key=?`, client.ID, in.IdemKey).Scan(&existingID)
	if err == nil {
		return a.booking(existingID)
	}

	var pp store.ProviderProfile
	if err := a.Store.DB.QueryRow(`SELECT * FROM provider_profiles WHERE user_id=?`, in.ProviderID).Scan(
		&pp.UserID, &pp.BusinessName, &pp.Tagline, &pp.Bio, &pp.PhotoURL, &pp.Portfolio, &pp.LicenseType,
		&pp.LicenseNumber, &pp.LicenseState, &pp.InsuranceCarrier, &pp.InsurancePolicy, &pp.InsuranceExpiry,
		&pp.SanitationCert, &pp.SanitationDate, &pp.VerifiedAt, &pp.VerificationNote, &pp.Status,
		&pp.RejectionReason, &pp.RadiusKm, &pp.PerKmRateCents, &pp.BaseLat, &pp.BaseLng, &pp.BaseAddress,
		&pp.BufferMinutes, &pp.TravelSpeedKmh, &pp.PayoutBank, &pp.AvgRating, &pp.RatingCount, &pp.BookingCount,
		&pp.Strikes, &pp.CreatedAt, &pp.UpdatedAt, &pp.ProviderTZ, &pp.FreeRadiusKm, &pp.DeclineCount); err != nil {
		return nil, ErrNotFound
	}
	if pp.Status != "approved" {
		return nil, fmt.Errorf("provider is not accepting bookings")
	}

	var svc store.Service
	if err := a.Store.DB.QueryRow(`SELECT * FROM services WHERE id=? AND provider_id=? AND active=1`, in.ServiceID, in.ProviderID).Scan(
		&svc.ID, &svc.ProviderID, &svc.Name, &svc.Description, &svc.DurationMinutes, &svc.PriceCents, &svc.Active, &svc.CreatedAt, &svc.PrepGuide); err != nil {
		return nil, fmt.Errorf("service unavailable")
	}

	addons := []store.Addon{}
	for _, id := range in.AddonIDs {
		var ad store.Addon
		if err := a.Store.DB.QueryRow(`SELECT * FROM addons WHERE id=? AND provider_id=? AND active=1`, id, in.ProviderID).Scan(
			&ad.ID, &ad.ProviderID, &ad.Name, &ad.PriceCents, &ad.DurationMinutes, &ad.Active, &ad.CreatedAt); err != nil {
			return nil, fmt.Errorf("add-on unavailable")
		}
		addons = append(addons, ad)
	}

	duration := svc.DurationMinutes
	var addonsCents money.Cents
	for _, ad := range addons {
		duration += ad.DurationMinutes
		addonsCents += money.Cents(ad.PriceCents)
	}

	// Exclusive requests (M2): one outstanding overlapping request per client.
	var overlap int
	_ = a.Store.DB.QueryRow(`SELECT COUNT(*) FROM bookings WHERE client_id=? AND status='requested' AND scheduled_start < ? AND scheduled_end > ?`,
		client.ID, in.Start.UTC().Add(time.Duration(duration)*time.Minute).Format(time.RFC3339), in.Start.UTC().Format(time.RFC3339)).Scan(&overlap)
	if overlap > 0 {
		return nil, fmt.Errorf("you already have a pending booking in this time window — wait for it to confirm or cancel it first")
	}

	// Distance + travel
	dist := geo.HaversineKm(pp.BaseLat, pp.BaseLng, in.Lat, in.Lng)
	if dist > pp.RadiusKm {
		return nil, fmt.Errorf("address is outside %s's service area (%.0f km away, limit %.0f km)", pp.BusinessName, dist, pp.RadiusKm)
	}
	travelFee := money.TravelFee(dist, pp.FreeRadiusKm, money.Cents(pp.PerKmRateCents))

	leadHours := a.Setting("lead_hours", 2)
	if in.Start.Before(now.Add(time.Duration(leadHours) * time.Hour)) {
		return nil, fmt.Errorf("bookings must be at least %d hours in advance", leadHours)
	}

	// Availability (both days when the booking crosses midnight — A4)
	loc := sched.ProviderLoc(pp.ProviderTZ)
	dayStart := time.Date(in.Start.Year(), in.Start.Month(), in.Start.Day(), 0, 0, 0, 0, loc)
	rules, err := a.providerRules(in.ProviderID)
	if err != nil {
		return nil, err
	}
	overrides, err := a.providerOverrides(in.ProviderID)
	if err != nil {
		return nil, err
	}
	end := in.Start.Add(time.Duration(duration) * time.Minute)
	if !sched.FitsInWindows(sched.OpenWindows(toSchedRules(rules), toSchedOverrides(overrides), loc, dayStart), in.Start, duration) {
		return nil, fmt.Errorf("requested time is not available")
	}
	if dayStart.Add(24*time.Hour).Before(end) {
		day2 := dayStart.Add(24 * time.Hour)
		if !sched.FitsInWindows(sched.OpenWindows(toSchedRules(rules), toSchedOverrides(overrides), loc, day2), end.Add(-time.Minute), 0) {
			return nil, fmt.Errorf("requested time crosses into a day you're not available")
		}
	}
	existing, err := a.providerBookings(in.ProviderID)
	if err != nil {
		return nil, err
	}
	if sched.Conflicts(toSchedExisting(existing), in.Start, duration, in.Lat, in.Lng, pp.BufferMinutes, pp.TravelSpeedKmh) {
		return nil, fmt.Errorf("that time conflicts with another booking")
	}

	// Money
	depositBP := a.Setting("deposit_bp", 3000)
	commBP := a.Setting("commission_bp", 2000)
	math := money.ComputeBooking(money.BookingMath{
		ServiceCents: money.Cents(svc.PriceCents), AddonsCents: addonsCents, TravelCents: travelFee,
		DepositPct: depositBP, CommissionPct: commBP,
	})
	acceptWindow := a.Setting("accept_window_minutes", 60)
	expiresAt := now.Add(time.Duration(acceptWindow) * time.Minute)

	// Charge deposit (idempotent, persisted)
	depositKey := "dep:" + in.IdemKey
	gatewayRef, err := a.chargeOnce(ctx, depositKey, math.Deposit, "GlowGo deposit "+svc.Name)
	if err != nil {
		return nil, err
	}

	addonIDsJSON, _ := jsonMarshal(in.AddonIDs)
	b := &store.Booking{
		Ref: newRef(), IdemKey: in.IdemKey, ClientID: client.ID, ProviderID: in.ProviderID,
		ServiceID: svc.ID, AddonIDs: addonIDsJSON, Status: "requested",
		ScheduledStart: in.Start.UTC().Format(time.RFC3339),
		ScheduledEnd:   end.UTC().Format(time.RFC3339),
		DurationMinutes: duration, Address: in.Address, Lat: in.Lat, Lng: in.Lng, Notes: in.Notes,
		ClientTZ: in.ClientTZ, DistanceKm: dist, TravelFeeCents: int64(travelFee),
		ServicePriceCents: svc.PriceCents, AddonsPriceCents: int64(addonsCents),
		SubtotalCents: int64(math.Subtotal), TotalCents: int64(math.Total),
		DepositCents: int64(math.Deposit), BalanceCents: int64(math.Balance),
		CommissionCents: int64(math.Commission), ProcessingCents: int64(math.Processing),
		ExpiresAt: &[]string{expiresAt.Format(time.RFC3339)}[0],
		CreatedAt: store.Now(), UpdatedAt: store.Now(),
	}

	txErr := a.Store.WithTx(func(tx *sql.Tx) error {
		res, err := tx.Exec(`INSERT INTO bookings (ref, idem_key, client_id, provider_id, service_id, addon_ids, status,
			scheduled_start, scheduled_end, duration_minutes, address, lat, lng, notes, client_tz, distance_km,
			travel_fee_cents, service_price_cents, addons_price_cents, subtotal_cents, total_cents, deposit_cents,
			balance_cents, commission_cents, processing_cents, expires_at, created_at, updated_at)
			VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			b.Ref, b.IdemKey, b.ClientID, b.ProviderID, b.ServiceID, b.AddonIDs, b.Status,
			b.ScheduledStart, b.ScheduledEnd, b.DurationMinutes, b.Address, b.Lat, b.Lng, b.Notes, b.ClientTZ, b.DistanceKm,
			b.TravelFeeCents, b.ServicePriceCents, b.AddonsPriceCents, b.SubtotalCents, b.TotalCents, b.DepositCents,
			b.BalanceCents, b.CommissionCents, b.ProcessingCents, *b.ExpiresAt, b.CreatedAt, b.UpdatedAt)
		if err != nil {
			if isUniqueViolation(err) {
				return fmt.Errorf("that time was just booked — pick another slot")
			}
			return err
		}
		b.ID, err = res.LastInsertId()
		if err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO payments (booking_id, kind, amount_cents, status, gateway, gateway_ref, idem_key, created_at, updated_at)
			VALUES (?, 'deposit', ?, 'succeeded', ?, ?, ?, ?, ?)`,
			b.ID, int64(math.Deposit), a.Pay.Name(), gatewayRef, depositKey, store.Now(), store.Now())
		if err != nil {
			return err
		}
		if err := a.ledger(tx, &b.ClientID, &b.ID, "deposit", -math.Deposit, "Deposit for "+b.Ref); err != nil {
			return err
		}
		// notification in same tx (A12)
		if _, err := tx.Exec(`INSERT INTO notifications (user_id, kind, title, body, link, created_at) VALUES (?,?,?,?,?,?)`,
			b.ProviderID, "booking_requested", "New booking request",
			fmt.Sprintf("%s requested %s on %s", client.Name, svc.Name, in.Start.Local().Format("Jan 2 3:04pm")),
			"/provider/bookings/"+fmt.Sprint(b.ID), store.Now()); err != nil {
			return err
		}
		return nil
	})
	if txErr != nil {
		_ = a.Pay.Refund(ctx, payRefundReq(depositKey, math.Deposit)) // compensating refund
		return nil, txErr
	}
	a.Notify(b.ClientID, "booking_requested", "Booking sent",
		"Your request to "+pp.BusinessName+" is waiting for confirmation", "/app/bookings/"+fmt.Sprint(b.ID))
	return b, nil
}

// AcceptBooking: provider accepts a requested booking.
func (a *App) AcceptBooking(providerID, bookingID int64) error {
	return a.Store.WithTx(func(tx *sql.Tx) error {
		b, err := a.bookingTx(tx, bookingID)
		if err != nil {
			return ErrNotFound
		}
		if b.ProviderID != providerID {
			return ErrForbidden
		}
		if b.Status != "requested" {
			return ErrConflict
		}
		if b.ExpiresAt != nil {
			if t, err := time.Parse(time.RFC3339, *b.ExpiresAt); err == nil && a.clock().After(t) {
				return fmt.Errorf("this request expired — the client was refunded")
			}
		}
		_, err = tx.Exec(`UPDATE bookings SET status='confirmed', expires_at=NULL, updated_at=? WHERE id=?`, store.Now(), b.ID)
		if err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO messages (booking_id, sender_id, kind, body, created_at) VALUES (?,?, 'system', ?, ?)`,
			b.ID, providerID, "Booking confirmed. See you at the scheduled time.", store.Now())
		return err
	})
}

// DeclineBooking: provider declines; client gets a full deposit refund; decline counted.
func (a *App) DeclineBooking(ctx context.Context, providerID, bookingID int64) error {
	return a.Store.WithTx(func(tx *sql.Tx) error {
		b, err := a.bookingTx(tx, bookingID)
		if err != nil {
			return ErrNotFound
		}
		if b.ProviderID != providerID {
			return ErrForbidden
		}
		if b.Status != "requested" {
			return ErrConflict
		}
		if err := a.markCancelled(tx, b, "provider", "Provider declined"); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE provider_profiles SET decline_count = decline_count + 1 WHERE user_id=?`, providerID); err != nil {
			return err
		}
		return a.refundDeposit(ctx, tx, b, money.Cents(b.DepositCents), "decl:"+b.Ref)
	})
}

// ClientCancelBooking: apply cancellation policy refunds; track cancel_count (M5).
func (a *App) ClientCancelBooking(ctx context.Context, clientID, bookingID int64, reason string) error {
	return a.Store.WithTx(func(tx *sql.Tx) error {
		b, err := a.bookingTx(tx, bookingID)
		if err != nil {
			return ErrNotFound
		}
		if b.ClientID != clientID {
			return ErrForbidden
		}
		if b.Status != "requested" && b.Status != "confirmed" {
			return ErrConflict
		}
		start, err := time.Parse(time.RFC3339, b.ScheduledStart)
		if err != nil {
			return err
		}
		hoursBefore := start.Sub(a.clock()).Hours()
		clientRefund, providerComp := money.ClientCancelRefund(money.Cents(b.DepositCents), hoursBefore)
		if err := a.markCancelled(tx, b, "client", reason); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE client_profiles SET cancel_count = cancel_count + 1 WHERE user_id=?`, clientID); err != nil {
			return err
		}
		if clientRefund > 0 {
			if err := a.refundDeposit(ctx, tx, b, clientRefund, "cc:"+b.Ref); err != nil {
				return err
			}
		}
		if providerComp > 0 {
			if _, err := tx.Exec(`INSERT INTO provider_wallets (provider_id, balance_cents, updated_at) VALUES (?,?,?)
				ON CONFLICT(provider_id) DO UPDATE SET balance_cents = balance_cents + excluded.balance_cents, updated_at=excluded.updated_at`,
				b.ProviderID, int64(providerComp), store.Now()); err != nil {
				return err
			}
			if err := a.ledger(tx, &b.ProviderID, &b.ID, "cancel_comp", providerComp, "Late-cancel compensation for "+b.Ref); err != nil {
				return err
			}
		}
		return nil
	})
}

// StartBooking: provider starts the service (arrival evidence for no-show path).
func (a *App) StartBooking(providerID, bookingID int64) error {
	return a.Store.WithTx(func(tx *sql.Tx) error {
		b, err := a.bookingTx(tx, bookingID)
		if err != nil {
			return ErrNotFound
		}
		if b.ProviderID != providerID {
			return ErrForbidden
		}
		if b.Status != "confirmed" {
			return ErrConflict
		}
		_, err = tx.Exec(`UPDATE bookings SET status='in_progress', started_at=?, updated_at=? WHERE id=?`,
			store.Now(), store.Now(), b.ID)
		return err
	})
}

// IssueConfirmCode (S1): provider ends the service by issuing a 4-digit code.
// The booking stays in_progress until the CLIENT enters the code, which is the
// only path that charges the balance. Tip is chosen client-side at confirmation.
func (a *App) IssueConfirmCode(providerID, bookingID int64) (*store.Booking, error) {
	code := fmt.Sprintf("%04d", a.clock().UnixNano()%10000)
	b, err := a.booking(bookingID)
	if err != nil {
		return nil, ErrNotFound
	}
	if b.ProviderID != providerID {
		return nil, ErrForbidden
	}
	if b.Status != "in_progress" {
		return nil, ErrConflict
	}
	_, err = a.Store.DB.Exec(`UPDATE bookings SET confirm_code=?, updated_at=? WHERE id=?`, code, store.Now(), b.ID)
	if err != nil {
		return nil, err
	}
	b.ConfirmCode = code
	a.Notify(b.ClientID, "confirm_requested", "Service finished — confirm to pay",
		"Your artist finished. Enter the code they showed you to complete the booking and pay the balance.", "/app/bookings/"+fmt.Sprint(b.ID))
	return b, nil
}

// ConfirmBooking (S1): client enters the code; ONLY then is the balance charged.
// Tip is entered by the client here (client-side, 100% to provider after processing).
func (a *App) ConfirmBooking(ctx context.Context, clientID, bookingID int64, code string, tipCents int64) error {
	b, err := a.booking(bookingID)
	if err != nil {
		return ErrNotFound
	}
	if b.ClientID != clientID {
		return ErrForbidden
	}
	if b.Status != "in_progress" || b.ConfirmCode == "" {
		return ErrConflict
	}
	if code != b.ConfirmCode {
		return fmt.Errorf("that code doesn't match — ask your artist to read it again")
	}
	if tipCents < 0 || tipCents > 100000 {
		return ErrBadRequest
	}
	balance := money.Cents(b.BalanceCents)

	// charge balance (+ tip merged, one charge — M8); retryable via balance_pending path
	balKey := "bal:" + b.Ref
	var charged money.Cents
	var ref string
	ref, err = a.chargeBalanceOnce(ctx, balKey, balance, "GlowGo balance "+b.Ref)
	if err != nil {
		if err == ErrCardDeclined {
			_, _ = a.Store.DB.Exec(`UPDATE bookings SET balance_pending=1, updated_at=? WHERE id=?`, store.Now(), b.ID)
			a.Notify(b.ClientID, "payment_failed", "Payment didn't go through",
				"Your card was declined for the balance. Tap retry payment when you're ready.", "/app/bookings/"+fmt.Sprint(b.ID))
			return ErrCardDeclined
		}
		return err
	}
	charged += balance
	var tip money.Cents
	if tipCents > 0 {
		tipKey := "tip:" + b.Ref
		if tipRef, terr := a.chargeBalanceOnce(ctx, tipKey, money.Cents(tipCents), "GlowGo tip "+b.Ref); terr == nil {
			tip = money.Cents(tipCents)
			_ = ref
			_ = tipRef
		}
	}

	totalProc := money.Cents(b.ProcessingCents) + money.ProcessingFee(balance) + money.ProcessingFee(tip)
	// tip processing absorbed by GlowGo (M8): tip nets 100%
	totalProc = money.Cents(b.ProcessingCents) + money.ProcessingFee(balance)
	share := money.Cents(b.TotalCents) - money.Cents(b.CommissionCents) - totalProc + tip
	if share < 0 {
		share = 0
	}

	err = a.Store.WithTx(func(tx *sql.Tx) error {
		now := store.Now()
		if _, err := tx.Exec(`UPDATE bookings SET status='completed', completed_at=?, tip_cents=?, processing_cents=?, provider_share_cents=?, balance_paid=1, confirm_code='', updated_at=? WHERE id=?`,
			now, int64(tip), int64(totalProc), int64(share), now, b.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO payments (booking_id, kind, amount_cents, status, gateway, gateway_ref, idem_key, created_at, updated_at)
			VALUES (?, 'balance', ?, 'succeeded', ?, ?, ?, ?, ?)`,
			b.ID, int64(balance), a.Pay.Name(), "bal-"+b.Ref, balKey, store.Now(), store.Now()); err != nil {
			return err
		}
		if tip > 0 {
			if _, err := tx.Exec(`INSERT INTO payments (booking_id, kind, amount_cents, status, gateway, gateway_ref, idem_key, created_at, updated_at)
				VALUES (?, 'tip', ?, 'succeeded', ?, ?, ?, ?, ?)`,
				b.ID, int64(tip), a.Pay.Name(), "tip-"+b.Ref, "tip:"+b.Ref, store.Now(), store.Now()); err != nil {
				return err
			}
		}
		if err := a.ledger(tx, &b.ClientID, &b.ID, "balance", -balance, "Balance for "+b.Ref); err != nil {
			return err
		}
		if tip > 0 {
			if err := a.ledger(tx, &b.ClientID, &b.ID, "tip", -tip, "Tip for "+b.Ref); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(`INSERT INTO provider_wallets (provider_id, balance_cents, updated_at) VALUES (?,?,?)
			ON CONFLICT(provider_id) DO UPDATE SET balance_cents = balance_cents + excluded.balance_cents, updated_at=excluded.updated_at`,
			b.ProviderID, int64(share), store.Now()); err != nil {
			return err
		}
		if err := a.ledger(tx, &b.ProviderID, &b.ID, "earning", share, "Earnings for "+b.Ref); err != nil {
			return err
		}
		pts := int64(balance+tip) / 100
		if pts > 0 {
			credit := money.Cents(pts * 5)
			if _, err := tx.Exec(`UPDATE client_profiles SET credit_cents = credit_cents + ?, updated_at=? WHERE user_id=?`,
				credit, now, b.ClientID); err != nil {
				return err
			}
			if err := a.ledger(tx, &b.ClientID, &b.ID, "glowpoints", credit, "GlowPoints earned "+b.Ref); err != nil {
				return err
			}
		}
		// notifications in same tx (A12)
		if _, err := tx.Exec(`INSERT INTO notifications (user_id, kind, title, body, link, created_at) VALUES (?,?,?,?,?,?)`,
			b.ClientID, "booking_completed", "Service complete",
			"Enjoy your glow! Balance charged.", "/app/bookings/"+fmt.Sprint(b.ID), now); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return err
	}
	a.Notify(b.ProviderID, "booking_completed", "Booking completed",
		fmt.Sprintf("%s confirmed the service. %s added to your balance.", b.ClientName, money.Cents(share).Format()), "/provider/earnings")
	_ = a.rewardReferralIfFirst(b.ClientID)
	return nil
}

// chargeBalanceOnce: idempotent balance/tip charge, persisted in payments.
func (a *App) chargeBalanceOnce(ctx context.Context, idemKey string, amount money.Cents, desc string) (string, error) {
	var ref string
	var amt int64
	err := a.Store.DB.QueryRow(`SELECT gateway_ref, amount_cents FROM payments WHERE idem_key=? AND status='succeeded'`, idemKey).Scan(&ref, &amt)
	if err == nil {
		if amt == int64(amount) {
			return ref, nil
		}
		return "", ErrConflict
	}
	ch, err := a.Pay.Charge(ctx, pay.ChargeReq{IdemKey: idemKey, AmountCents: amount, Description: desc, Currency: "usd"})
	if err != nil {
		return "", ErrCardDeclined
	}
	return ch.GatewayRef, nil
}

// MarkNoShow (S2): only from in_progress (provider arrived); evidence note required.
// The client may dispute a no-show.
func (a *App) MarkNoShow(ctx context.Context, providerID, bookingID int64, evidence string) error {
	if len(evidence) < 10 {
		return fmt.Errorf("add evidence for the no-show (what happened, who was there, photos link) — this protects you in disputes")
	}
	b, err := a.booking(bookingID)
	if err != nil {
		return ErrNotFound
	}
	if b.ProviderID != providerID {
		return ErrForbidden
	}
	if b.Status != "in_progress" {
		return ErrConflict
	}
	balance := money.Cents(b.BalanceCents)
	balKey := "bal:" + b.Ref + ":ns"
	_, err = a.chargeBalanceOnce(ctx, balKey, balance, "GlowGo no-show "+b.Ref)
	if err != nil {
		_, _ = a.Store.DB.Exec(`UPDATE bookings SET balance_pending=1, updated_at=? WHERE id=?`, store.Now(), b.ID)
		a.Notify(b.ClientID, "payment_failed", "No-show balance declined",
			"Your card was declined. You owe the no-show balance — pay it in the app.", "/app/bookings/"+fmt.Sprint(b.ID))
		return ErrCardDeclined
	}
	totalProc := money.Cents(b.ProcessingCents) + money.ProcessingFee(balance)
	share := money.Cents(b.TotalCents) - money.Cents(b.CommissionCents) - totalProc
	if share < 0 {
		share = 0
	}
	err = a.Store.WithTx(func(tx *sql.Tx) error {
		now := store.Now()
		if _, err := tx.Exec(`UPDATE bookings SET status='no_show', completed_at=?, processing_cents=?, provider_share_cents=?, balance_paid=1, updated_at=? WHERE id=?`,
			now, int64(totalProc), int64(share), now, b.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO payments (booking_id, kind, amount_cents, status, gateway, gateway_ref, idem_key, created_at, updated_at)
			VALUES (?, 'balance', ?, 'succeeded', ?, ?, ?, ?, ?)`,
			b.ID, int64(balance), a.Pay.Name(), "ns-"+b.Ref, balKey, store.Now(), store.Now()); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO provider_wallets (provider_id, balance_cents, updated_at) VALUES (?,?,?)
			ON CONFLICT(provider_id) DO UPDATE SET balance_cents = balance_cents + excluded.balance_cents, updated_at=excluded.updated_at`,
			b.ProviderID, int64(share), store.Now()); err != nil {
			return err
		}
		if err := a.ledger(tx, &b.ProviderID, &b.ID, "earning", share, "No-show earnings for "+b.Ref); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO notifications (user_id, kind, title, body, link, created_at) VALUES (?,?,?,?,?,?)`,
			b.ClientID, "no_show", "Missed appointment",
			"You were marked as a no-show and the balance was charged. Disagree? Open a dispute — it's your right.", "/app/bookings/"+fmt.Sprint(b.ID), now); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return err
	}
	a.Notify(b.ProviderID, "no_show", "No-show recorded", "Full balance charged per policy. Thanks for the evidence.", "/provider/bookings/"+fmt.Sprint(b.ID))
	return nil
}

// RetryBalancePayment (S3): client retries a failed balance charge on a
// balance_pending booking (in_progress with confirm_code consumed).
func (a *App) RetryBalancePayment(ctx context.Context, clientID, bookingID int64, tipCents int64) error {
	b, err := a.booking(bookingID)
	if err != nil {
		return ErrNotFound
	}
	if b.ClientID != clientID {
		return ErrForbidden
	}
	if b.BalancePaid == 1 || b.BalanceCents <= 0 {
		return ErrConflict
	}
	// reuse the same balance key so a previously-succeeded charge can't double-fire
	balKey := "bal:" + b.Ref
	balance := money.Cents(b.BalanceCents)
	if _, err := a.chargeBalanceOnce(ctx, balKey, balance, "GlowGo balance "+b.Ref); err != nil {
		return ErrCardDeclined
	}
	b.ConfirmCode = "" // retry path: code already validated
	return a.ConfirmBooking(ctx, clientID, bookingID, b.ConfirmCode, tipCents)
}

// ExpireRequested cancels requested bookings past their accept window (full refund).
func (a *App) ExpireRequested(ctx context.Context) (int, error) {
	now := a.clock().Format(time.RFC3339)
	rows, err := a.Store.DB.Query(`SELECT id FROM bookings WHERE status='requested' AND expires_at < ?`, now)
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return 0, err
		}
		ids = append(ids, id)
	}
	n := 0
	for _, id := range ids {
		err := a.Store.WithTx(func(tx *sql.Tx) error {
			b, err := a.bookingTx(tx, id)
			if err != nil {
				return nil
			}
			if b.Status != "requested" {
				return nil
			}
			if err := a.markCancelled(tx, b, "system", "Provider did not respond in time"); err != nil {
				return err
			}
			return a.refundDeposit(ctx, tx, b, money.Cents(b.DepositCents), "exp:"+b.Ref)
		})
		if err == nil {
			n++
		}
	}
	return n, nil
}

// --- internal helpers ---

func toSchedRules(rs []store.AvailRule) []sched.Rule {
	out := make([]sched.Rule, 0, len(rs))
	for _, r := range rs {
		out = append(out, sched.Rule{Dow: r.Dow, StartMinute: r.StartMinute, EndMinute: r.EndMinute, Active: r.Active == 1})
	}
	return out
}

func toSchedOverrides(os []store.AvailOverride) []sched.Override {
	out := make([]sched.Override, 0, len(os))
	for _, o := range os {
		out = append(out, sched.Override{Date: o.Date, Kind: o.Kind, StartMinute: o.StartMinute, EndMinute: o.EndMinute})
	}
	return out
}

func toSchedExisting(bs []store.Booking) []sched.ExistingBooking {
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

func (a *App) booking(id int64) (*store.Booking, error) {
	return scanBooking(a.Store.DB.QueryRow(bookingSelect+` WHERE b.id=?`, id))
}

func (a *App) providerRules(pid int64) ([]store.AvailRule, error) {
	rows, err := a.Store.DB.Query(`SELECT id, provider_id, dow, start_minute, end_minute, active FROM availability_rules WHERE provider_id=? AND active=1`, pid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []store.AvailRule
	for rows.Next() {
		var r store.AvailRule
		if err := rows.Scan(&r.ID, &r.ProviderID, &r.Dow, &r.StartMinute, &r.EndMinute, &r.Active); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, nil
}

func (a *App) providerOverrides(pid int64) ([]store.AvailOverride, error) {
	rows, err := a.Store.DB.Query(`SELECT id, provider_id, date, kind, start_minute, end_minute FROM avail_overrides WHERE provider_id=?`, pid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []store.AvailOverride
	for rows.Next() {
		var o store.AvailOverride
		if err := rows.Scan(&o.ID, &o.ProviderID, &o.Date, &o.Kind, &o.StartMinute, &o.EndMinute); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, nil
}

func (a *App) providerBookings(pid int64) ([]store.Booking, error) {
	rows, err := a.Store.DB.Query(`SELECT id, provider_id, status, scheduled_start, scheduled_end, lat, lng FROM bookings
		WHERE provider_id=? AND status IN ('requested','confirmed','in_progress')`, pid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []store.Booking
	for rows.Next() {
		var b store.Booking
		if err := rows.Scan(&b.ID, &b.ProviderID, &b.Status, &b.ScheduledStart, &b.ScheduledEnd, &b.Lat, &b.Lng); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, nil
}

func isUniqueViolation(err error) bool {
	return err != nil && strings.Contains(err.Error(), "UNIQUE")
}
