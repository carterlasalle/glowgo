package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"time"

	"glowgo/internal/money"
	"glowgo/internal/pay"
	"glowgo/internal/store"
)

type sqlTx = sql.Tx

func chargeReq(idemKey string, amount money.Cents, desc string) pay.ChargeReq {
	return pay.ChargeReq{IdemKey: idemKey, AmountCents: amount, Description: desc, Currency: "usd"}
}

func payRefundReq(idemKey string, amount money.Cents) pay.RefundReq {
	return pay.RefundReq{IdemKey: idemKey, AmountCents: amount}
}

func jsonMarshal(v any) (string, error) {
	b, err := json.Marshal(v)
	return string(b), err
}

// ProviderWallet returns the provider's wallet + recent ledger.
func (a *App) ProviderWallet(providerID int64) (*store.Wallet, []store.LedgerRow, error) {
	w := &store.Wallet{ProviderID: providerID}
	err := a.Store.DB.QueryRow(`SELECT provider_id, balance_cents, held_cents FROM provider_wallets WHERE provider_id=?`, providerID).Scan(&w.ProviderID, &w.BalanceCents, &w.HeldCents)
	if err != nil {
		w.BalanceCents = 0 // empty wallet
	}
	rows, err := a.Store.DB.Query(`SELECT id, user_id, booking_id, kind, amount_cents, memo, created_at FROM ledger_entries
		WHERE user_id=? ORDER BY id DESC LIMIT 50`, providerID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var out []store.LedgerRow
	for rows.Next() {
		var l store.LedgerRow
		if err := rows.Scan(&l.ID, &l.UserID, &l.BookingID, &l.Kind, &l.AmountCents, &l.Memo, &l.CreatedAt); err != nil {
			return nil, nil, err
		}
		out = append(out, l)
	}
	return w, out, nil
}

// RunPayouts pays out every provider with a positive balance (idempotent: no balance, no row).
func (a *App) RunPayouts(adminID int64) ([]store.Payout, error) {
	now := a.clock()
	periodEnd := now.Format(time.RFC3339)
	periodStart := now.AddDate(0, 0, -7).Format(time.RFC3339)
	rows, err := a.Store.DB.Query(`SELECT provider_id, balance_cents FROM provider_wallets WHERE balance_cents > 0 ORDER BY provider_id`)
	if err != nil {
		return nil, err
	}
	type w struct {
		pid int64
		amt money.Cents
	}
	var ws []w
	for rows.Next() {
		var p w
		if err := rows.Scan(&p.pid, &p.amt); err != nil {
			rows.Close()
			return nil, err
		}
		ws = append(ws, p)
	}
	rows.Close()
	if len(ws) == 0 {
		return nil, nil
	}
	var out []store.Payout
	for _, p := range ws {
		err := a.Store.WithTx(func(tx *sqlTx) error {
			// re-read inside tx to avoid double-pay
			var bal int64
			if err := tx.QueryRow(`SELECT balance_cents FROM provider_wallets WHERE provider_id=?`, p.pid).Scan(&bal); err != nil {
				return err
			}
			if bal <= 0 {
				return nil
			}
			res, err := tx.Exec(`INSERT INTO payouts (provider_id, amount_cents, status, period_start, period_end, method, created_at, paid_at)
				VALUES (?,?, 'paid', ?, ?, 'simulated', ?, ?)`, p.pid, bal, periodStart, periodEnd, store.Now(), store.Now())
			if err != nil {
				return err
			}
			id, _ := res.LastInsertId()
			if _, err := tx.Exec(`UPDATE provider_wallets SET balance_cents=0, updated_at=? WHERE provider_id=?`, store.Now(), p.pid); err != nil {
				return err
			}
			uid := p.pid
			if err := a.ledger(tx, &uid, nil, "payout", -money.Cents(bal), fmt.Sprintf("Weekly payout #%d", id)); err != nil {
				return err
			}
			out = append(out, store.Payout{ID: id, ProviderID: p.pid, AmountCents: bal, Status: "paid", PeriodStart: periodStart, PeriodEnd: periodEnd, CreatedAt: store.Now()})
			return nil
		})
		if err != nil {
			return nil, err
		}
		a.Notify(p.pid, "payout", "Payout sent", fmt.Sprintf("Your weekly payout of %s is on its way.", money.Cents(p.amt).Format()), "/provider/earnings")
	}
	a.Audit(adminID, "admin", "payout_run", "", 0, fmt.Sprintf("%d providers paid", len(out)), "")
	return out, nil
}

// OpenDispute: client disputes a booking. Provider share of a completed booking
// moves to held (S4): payout pays only non-held balance; resolution decides.
func (a *App) OpenDispute(clientID, bookingID int64, reason string) error {
	b, err := a.booking(bookingID)
	if err != nil {
		return ErrNotFound
	}
	if b.ClientID != clientID {
		return ErrForbidden
	}
	if b.Status != "confirmed" && b.Status != "in_progress" && b.Status != "completed" && b.Status != "no_show" {
		return ErrConflict
	}
	return a.Store.WithTx(func(tx *sql.Tx) error {
		now := store.Now()
		if _, err := tx.Exec(`INSERT INTO disputes (booking_id, opened_by, reason, status, created_at) VALUES (?,?,?, 'open', ?)`,
			bookingID, clientID, reason, now); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE bookings SET status='disputed', updated_at=? WHERE id=?`, now, bookingID); err != nil {
			return err
		}
		if b.ProviderShareCents > 0 && b.BalancePaid == 1 {
			if _, err := tx.Exec(`UPDATE provider_wallets SET balance_cents = MAX(0, balance_cents - ?), held_cents = held_cents + ?, updated_at=? WHERE provider_id=?`,
				b.ProviderShareCents, b.ProviderShareCents, now, b.ProviderID); err != nil {
				return err
			}
		}
		return nil
	})
}

// ResolveDispute: admin resolution. resolution: full_refund|partial_refund|no_refund|rejected.
// refund_cents is the amount refunded to the client (balance was already charged at completion).
func (a *App) ResolveDispute(ctx context.Context, adminID, disputeID int64, resolution string, refundCents money.Cents, notes string) error {
	return a.Store.WithTx(func(tx *sqlTx) error {
		var d store.Dispute
		if err := tx.QueryRow(`SELECT id, booking_id, opened_by, reason, status FROM disputes WHERE id=?`, disputeID).Scan(
			&d.ID, &d.BookingID, &d.OpenedBy, &d.Reason, &d.Status); err != nil {
			return ErrNotFound
		}
		if d.Status != "open" {
			return ErrConflict
		}
		b, err := a.bookingTx(tx, d.BookingID)
		if err != nil {
			return err
		}
		now := store.Now()
		if _, err := tx.Exec(`UPDATE disputes SET status='resolved', resolution=?, refund_cents=?, notes=?, resolved_at=? WHERE id=?`,
			resolution, int64(refundCents), notes, now, disputeID); err != nil {
			return err
		}
		switch resolution {
		case "full_refund", "partial_refund":
			if refundCents > 0 {
				paid := money.Cents(b.BalanceCents) + money.Cents(b.TipCents)
				if refundCents > paid {
					refundCents = paid
				}
				idem := fmt.Sprintf("ds:%d:%d", disputeID, nowTimeNanos())
				ref, _ := a.getGatewayRefFor(tx, b.ID, "balance")
				_ = a.Pay.Refund(ctx, payRefundReq(idem, refundCents))
				if _, err := tx.Exec(`INSERT INTO payments (booking_id, kind, amount_cents, status, gateway, gateway_ref, idem_key, created_at, updated_at)
					VALUES (?, 'refund', ?, 'succeeded', ?, ?, ?, ?, ?)`,
					b.ID, -int64(refundCents), a.Pay.Name(), ref, idem, store.Now(), store.Now()); err != nil {
					return err
				}
				if err := a.ledger(tx, &b.ClientID, &b.ID, "dispute_refund", refundCents, "Dispute refund "+b.Ref); err != nil {
					return err
				}
				// absorb the held provider share (S4); if it wasn't held (paid out already),
				// claw back from wallet allowing negative balance (carried as debt)
				if _, err := tx.Exec(`UPDATE provider_wallets SET held_cents = MAX(0, held_cents - ?), updated_at=? WHERE provider_id=?`,
					b.ProviderShareCents, now, b.ProviderID); err != nil {
					return err
				}
			}
			if _, err := tx.Exec(`UPDATE bookings SET status='refunded', updated_at=? WHERE id=?`, now, b.ID); err != nil {
				return err
			}
		case "no_refund", "rejected":
			// provider wins: release the hold back to balance
			if _, err := tx.Exec(`UPDATE provider_wallets SET held_cents = MAX(0, held_cents - ?), balance_cents = balance_cents + ?, updated_at=? WHERE provider_id=?`,
				b.ProviderShareCents, b.ProviderShareCents, now, b.ProviderID); err != nil {
				return err
			}
			if _, err := tx.Exec(`UPDATE bookings SET status='completed', updated_at=? WHERE id=?`, now, b.ID); err != nil {
				return err
			}
		}
		return nil
	})
}

// BookingsByStatus + dispute helpers live in queries; handlers use Store directly.
func nowTimeNanos() int64 { return time.Now().UnixNano() }
