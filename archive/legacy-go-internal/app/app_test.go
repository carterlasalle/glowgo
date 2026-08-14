package app

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"glowgo/internal/auth"
	"glowgo/internal/config"
	"glowgo/internal/pay"
	"glowgo/internal/store"
)

type testEnv struct {
	a     *App
	st    *store.Store
	ctx   context.Context
	et    *time.Location
	svcID int64
}

func newTestEnv(t *testing.T) *testEnv {
	t.Helper()
	dir := t.TempDir()
	db, err := store.Open(filepath.Join(dir, "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	st := store.New(db)
	cfg := &config.Config{DataDir: dir, Mode: "test"}
	gateway := pay.NewSimulated()
	a := New(st, gateway, cfg)
	et, _ := time.LoadLocation("America/New_York")
	return &testEnv{a: a, st: st, ctx: context.Background(), et: et}
}

func (e *testEnv) mkUser(t *testing.T, email, name, role string) *store.User {
	t.Helper()
	hash, _ := auth.HashPassword("Password123")
	now := store.Now()
	res, err := e.st.DB.Exec(`INSERT INTO users (email, phone, password_hash, name, role, status, age_confirmed, created_at, updated_at)
		VALUES (?, '', ?, ?, ?, 'active', 1, ?, ?)`, email, hash, name, role, now, now)
	if err != nil {
		t.Fatal(err)
	}
	id, _ := res.LastInsertId()
	u := &store.User{ID: id, Email: email, Name: name, Role: role}
	if role == "client" {
		_, err = e.st.DB.Exec(`INSERT INTO client_profiles (user_id, referral_code, created_at, updated_at) VALUES (?, 'TST01', ?, ?)`, id, now, now)
	} else if role == "provider" {
		_, err = e.st.DB.Exec(`INSERT INTO provider_profiles (user_id, created_at, updated_at) VALUES (?,?,?)`, id, now, now)
	}
	if err != nil {
		t.Fatal(err)
	}
	return u
}

func (e *testEnv) approveProvider(t *testing.T, uid int64, lat, lng float64) {
	t.Helper()
	now := store.Now()
	_, err := e.st.DB.Exec(`UPDATE provider_profiles SET status='approved', verified_at=?, radius_km=40, per_km_rate_cents=200,
		base_lat=?, base_lng=?, base_address='Atlanta, GA', provider_tz='America/New_York', free_radius_km=5, updated_at=? WHERE user_id=?`,
		now, lat, lng, now, uid)
	if err != nil {
		t.Fatal(err)
	}
	res, err := e.st.DB.Exec(`INSERT INTO services (provider_id, name, description, duration_minutes, price_cents, active, created_at, prep_guide)
		VALUES (?, 'Signature Glow', 'test', 45, 6500, 1, ?, 'Shower before')`, uid, now)
	if err != nil {
		t.Fatal(err)
	}
	svcID, _ := res.LastInsertId()
	_, _ = e.st.DB.Exec(`INSERT INTO addons (provider_id, name, price_cents, duration_minutes, active, created_at) VALUES (?, 'Bronzer', 1500, 5, 1, ?)`, uid, now)
	for d := 1; d <= 6; d++ {
		_, _ = e.st.DB.Exec(`INSERT INTO availability_rules (provider_id, dow, start_minute, end_minute, active) VALUES (?,?,540,1020,1)`, uid, d)
	}
	e.svcID = svcID
}

func (e *testEnv) nextOpenDay() time.Time {
	// a Tuesday 10:00 ET at least 3 days out
	d := time.Now().In(e.et).AddDate(0, 0, 3)
	for d.Weekday() == time.Sunday {
		d = d.AddDate(0, 0, 1)
	}
	return time.Date(d.Year(), d.Month(), d.Day(), 10, 0, 0, 0, e.et)
}

var _ = os.Getenv

func TestFullLifecycleWithMoney(t *testing.T) {
	e := newTestEnv(t)
	client := e.mkUser(t, "c@test.dev", "Cara Client", "client")
	provider := e.mkUser(t, "p@test.dev", "Pat Provider", "provider")
	e.approveProvider(t, provider.ID, 33.749, -84.388)

	in := BookingInput{
		ProviderID: provider.ID, ServiceID: e.svcID, AddonIDs: []int64{},
		Start: e.nextOpenDay(), Address: "Atlanta, GA", Lat: 33.749, Lng: -84.388,
		Notes: "test", ClientTZ: "America/New_York", IdemKey: "lifecycle-1",
	}
	b, err := e.a.RequestBooking(e.ctx, client, in)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	if b.Status != "requested" || b.DepositCents != 1950 { // 30% of 6500
		t.Fatalf("booking state: %s dep=%d", b.Status, b.DepositCents)
	}

	// idempotent replay returns same booking
	b2, err := e.a.RequestBooking(e.ctx, client, in)
	if err != nil || b2.ID != b.ID {
		t.Fatalf("idem replay: %v %d vs %d", err, b2.ID, b.ID)
	}

	// exclusive requests: second overlapping request rejected
	in2 := in
	in2.IdemKey = "lifecycle-2"
	if _, err := e.a.RequestBooking(e.ctx, client, in2); err == nil {
		t.Fatal("second overlapping request should be rejected")
	}

	// provider accepts
	if err := e.a.AcceptBooking(provider.ID, b.ID); err != nil {
		t.Fatalf("accept: %v", err)
	}
	// start
	if err := e.a.StartBooking(provider.ID, b.ID); err != nil {
		t.Fatalf("start: %v", err)
	}
	// provider issues code
	bb, err := e.a.IssueConfirmCode(provider.ID, b.ID)
	if err != nil || bb.ConfirmCode == "" {
		t.Fatalf("code: %v", err)
	}
	// wrong code rejected
	if err := e.a.ConfirmBooking(e.ctx, client.ID, b.ID, "0000", 0); err == nil {
		t.Fatal("wrong code should fail")
	}
	// right code, tip $10
	if err := e.a.ConfirmBooking(e.ctx, client.ID, b.ID, bb.ConfirmCode, 1000); err != nil {
		t.Fatalf("confirm: %v", err)
	}
	// wallet credited: share = 6500 - 1300(comm) - 87(dep proc) - 162(bal proc) + 1000 tip = 5951
	w, _, err := e.a.ProviderWallet(provider.ID)
	if err != nil || w.BalanceCents != 5951 {
		t.Fatalf("wallet = %d, want 5951 (err %v)", w.BalanceCents, err)
	}
	// client got glowpoints: balance 4550 + tip 1000 = 5550 → 55 pts → 275¢ credit
	cp, _ := e.st.ClientProfile(client.ID)
	if cp.CreditCents != 275 {
		t.Fatalf("glowpoints credit = %d, want 275", cp.CreditCents)
	}
	// review
	if err := e.a.CreateReview(client.ID, b.ID, 5, "Great", "Perfect glow", []string{"even color"}); err != nil {
		t.Fatalf("review: %v", err)
	}
	// payout
	out, err := e.a.RunPayouts(1)
	if err != nil || len(out) != 1 || out[0].AmountCents != 5951 {
		t.Fatalf("payout: %+v err=%v", out, err)
	}
	w2, _, _ := e.a.ProviderWallet(provider.ID)
	if w2.BalanceCents != 0 {
		t.Fatalf("wallet after payout = %d, want 0", w2.BalanceCents)
	}
}

func TestCancellationRefundBranches(t *testing.T) {
	e := newTestEnv(t)
	client := e.mkUser(t, "c2@test.dev", "Cara", "client")
	provider := e.mkUser(t, "p2@test.dev", "Pat", "provider")
	e.approveProvider(t, provider.ID, 33.749, -84.388)

	// >=24h: full deposit refund
	start := e.nextOpenDay()
	in := BookingInput{ProviderID: provider.ID, ServiceID: e.svcID, Start: start,
		Address: "Atlanta, GA", Lat: 33.749, Lng: -84.388, ClientTZ: "America/New_York", IdemKey: "cc-1"}
	b, err := e.a.RequestBooking(e.ctx, client, in)
	if err != nil {
		t.Fatal(err)
	}
	_ = e.a.AcceptBooking(provider.ID, b.ID)
	if err := e.a.ClientCancelBooking(e.ctx, client.ID, b.ID, "plans changed"); err != nil {
		t.Fatalf("cancel: %v", err)
	}
	var refunds int
	_ = e.st.DB.QueryRow(`SELECT COUNT(*) FROM payments WHERE booking_id=? AND kind='refund' AND amount_cents < 0`, b.ID).Scan(&refunds)
	if refunds != 1 {
		t.Fatalf("expected 1 refund payment, got %d", refunds)
	}
	// provider wallet should NOT have compensation (>=24h)
	w, _, _ := e.a.ProviderWallet(provider.ID)
	if w.BalanceCents != 0 {
		t.Fatalf("provider comp on >=24h cancel = %d, want 0", w.BalanceCents)
	}
	// cancel_count tracked
	cp, _ := e.st.ClientProfile(client.ID)
	if cp.CancelCount != 1 {
		t.Fatalf("cancel_count = %d, want 1", cp.CancelCount)
	}

	// <24h: 50/50 split (simulate by booking close-in via direct DB time shift)
	in2 := BookingInput{ProviderID: provider.ID, ServiceID: e.svcID, Start: start.AddDate(0, 0, 1),
		Address: "Atlanta, GA", Lat: 33.749, Lng: -84.388, ClientTZ: "America/New_York", IdemKey: "cc-2"}
	b2, err := e.a.RequestBooking(e.ctx, client, in2)
	if err != nil {
		t.Fatal(err)
	}
	_ = e.a.AcceptBooking(provider.ID, b2.ID)
	// shift start to 2h from now
	near := time.Now().UTC().Add(2 * time.Hour).Format(time.RFC3339)
	_, _ = e.st.DB.Exec(`UPDATE bookings SET scheduled_start=?, scheduled_end=? WHERE id=?`, near, near, b2.ID)
	if err := e.a.ClientCancelBooking(e.ctx, client.ID, b2.ID, "too late"); err != nil {
		t.Fatalf("cancel2: %v", err)
	}
	// provider got half of deposit (975)
	w2, _, _ := e.a.ProviderWallet(provider.ID)
	if w2.BalanceCents != 975 {
		t.Fatalf("provider comp on <24h cancel = %d, want 975", w2.BalanceCents)
	}
}

func TestProviderDeclineRefundsAndStrike(t *testing.T) {
	e := newTestEnv(t)
	client := e.mkUser(t, "c3@test.dev", "Cara", "client")
	provider := e.mkUser(t, "p3@test.dev", "Pat", "provider")
	e.approveProvider(t, provider.ID, 33.749, -84.388)

	in := BookingInput{ProviderID: provider.ID, ServiceID: e.svcID, Start: e.nextOpenDay(),
		Address: "Atlanta, GA", Lat: 33.749, Lng: -84.388, ClientTZ: "America/New_York", IdemKey: "dec-1"}
	b, _ := e.a.RequestBooking(e.ctx, client, in)
	if err := e.a.DeclineBooking(e.ctx, provider.ID, b.ID); err != nil {
		t.Fatalf("decline: %v", err)
	}
	var refunds int
	_ = e.st.DB.QueryRow(`SELECT COUNT(*) FROM payments WHERE booking_id=? AND kind='refund'`, b.ID).Scan(&refunds)
	if refunds != 1 {
		t.Fatalf("decline should refund deposit, refunds=%d", refunds)
	}
	var dc int
	_ = e.st.DB.QueryRow(`SELECT decline_count FROM provider_profiles WHERE user_id=?`, provider.ID).Scan(&dc)
	if dc != 1 {
		t.Fatalf("decline_count = %d, want 1", dc)
	}
}

func TestNoShowRequiresStartAndEvidence(t *testing.T) {
	e := newTestEnv(t)
	client := e.mkUser(t, "c4@test.dev", "Cara", "client")
	provider := e.mkUser(t, "p4@test.dev", "Pat", "provider")
	e.approveProvider(t, provider.ID, 33.749, -84.388)

	in := BookingInput{ProviderID: provider.ID, ServiceID: e.svcID, Start: e.nextOpenDay(),
		Address: "Atlanta, GA", Lat: 33.749, Lng: -84.388, ClientTZ: "America/New_York", IdemKey: "ns-1"}
	b, _ := e.a.RequestBooking(e.ctx, client, in)
	_ = e.a.AcceptBooking(provider.ID, b.ID)
	// no-show before start → rejected
	if err := e.a.MarkNoShow(e.ctx, provider.ID, b.ID, "knocked, no answer"); err == nil {
		t.Fatal("no-show before start should be rejected")
	}
	// no-show without evidence → rejected
	_ = e.a.StartBooking(provider.ID, b.ID)
	if err := e.a.MarkNoShow(e.ctx, provider.ID, b.ID, "short"); err == nil {
		t.Fatal("no-show without evidence should be rejected")
	}
	// proper no-show
	if err := e.a.MarkNoShow(e.ctx, provider.ID, b.ID, "Arrived 10:02, knocked 3x until 10:35, no answer. Photo: door view."); err != nil {
		t.Fatalf("no-show: %v", err)
	}
	// balance charged, provider paid
	var bp int
	_ = e.st.DB.QueryRow(`SELECT balance_paid FROM bookings WHERE id=?`, b.ID).Scan(&bp)
	if bp != 1 {
		t.Fatal("no-show balance should be paid")
	}
	// client can dispute a no-show
	if err := e.a.OpenDispute(client.ID, b.ID, "I was home the whole time"); err != nil {
		t.Fatalf("dispute after no-show: %v", err)
	}
}

func TestDisputeHoldAndResolution(t *testing.T) {
	e := newTestEnv(t)
	client := e.mkUser(t, "c5@test.dev", "Cara", "client")
	provider := e.mkUser(t, "p5@test.dev", "Pat", "provider")
	e.approveProvider(t, provider.ID, 33.749, -84.388)

	in := BookingInput{ProviderID: provider.ID, ServiceID: e.svcID, Start: e.nextOpenDay(),
		Address: "Atlanta, GA", Lat: 33.749, Lng: -84.388, ClientTZ: "America/New_York", IdemKey: "ds-1"}
	b, _ := e.a.RequestBooking(e.ctx, client, in)
	_ = e.a.AcceptBooking(provider.ID, b.ID)
	_ = e.a.StartBooking(provider.ID, b.ID)
	bb, _ := e.a.IssueConfirmCode(provider.ID, b.ID)
	_ = e.a.ConfirmBooking(e.ctx, client.ID, b.ID, bb.ConfirmCode, 0)
	share := int64(6500 - 1300 - 87 - 162) // 4951
	w, _, _ := e.a.ProviderWallet(provider.ID)
	if w.BalanceCents != share {
		t.Fatalf("wallet = %d want %d", w.BalanceCents, share)
	}
	// dispute → share moves to held
	_ = e.a.OpenDispute(client.ID, b.ID, "tan came out orange")
	var dispID int64
	_ = e.st.DB.QueryRow(`SELECT id FROM disputes WHERE booking_id=?`, b.ID).Scan(&dispID)
	w2, _, _ := e.a.ProviderWallet(provider.ID)
	if w2.BalanceCents != 0 || w2.HeldCents != share {
		t.Fatalf("after dispute: bal=%d held=%d want 0/%d", w2.BalanceCents, w2.HeldCents, share)
	}
	// payout pays nothing (all held)
	out, _ := e.a.RunPayouts(1)
	if len(out) != 0 {
		t.Fatalf("payout during hold should be empty: %+v", out)
	}
	// provider wins → hold released
	_ = e.a.ResolveDispute(e.ctx, 1, dispID, "no_refund", 0, "evidence showed service delivered")
	w3, _, _ := e.a.ProviderWallet(provider.ID)
	if w3.BalanceCents != share || w3.HeldCents != 0 {
		t.Fatalf("after provider win: bal=%d held=%d", w3.BalanceCents, w3.HeldCents)
	}
}

func TestBalanceDeclineRetryPath(t *testing.T) {
	e := newTestEnv(t)
	client := e.mkUser(t, "c6@test.dev", "Cara", "client")
	provider := e.mkUser(t, "p6@test.dev", "Pat", "provider")
	e.approveProvider(t, provider.ID, 33.749, -84.388)

	in := BookingInput{ProviderID: provider.ID, ServiceID: e.svcID, Start: e.nextOpenDay(),
		Address: "Atlanta, GA", Lat: 33.749, Lng: -84.388, ClientTZ: "America/New_York", IdemKey: "bp-1"}
	b, _ := e.a.RequestBooking(e.ctx, client, in)
	_ = e.a.AcceptBooking(provider.ID, b.ID)
	_ = e.a.StartBooking(provider.ID, b.ID)
	bb, _ := e.a.IssueConfirmCode(provider.ID, b.ID)
	// simulate decline on balance charge
	sim := e.a.Pay.(*pay.SimulatedGateway)
	sim.FailCharge("bal:" + b.Ref)
	if err := e.a.ConfirmBooking(e.ctx, client.ID, b.ID, bb.ConfirmCode, 0); err != ErrCardDeclined {
		t.Fatalf("expected decline, got %v", err)
	}
	var pending int
	_ = e.st.DB.QueryRow(`SELECT balance_pending FROM bookings WHERE id=?`, b.ID).Scan(&pending)
	if pending != 1 {
		t.Fatal("balance_pending should be set")
	}
	// provider NOT paid yet
	w, _, _ := e.a.ProviderWallet(provider.ID)
	if w.BalanceCents != 0 {
		t.Fatalf("provider paid before balance collected: %d", w.BalanceCents)
	}
	// retry succeeds (FailCharge consumed)
	if err := e.a.ConfirmBooking(e.ctx, client.ID, b.ID, bb.ConfirmCode, 0); err != nil {
		t.Fatalf("retry confirm: %v", err)
	}
	w2, _, _ := e.a.ProviderWallet(provider.ID)
	if w2.BalanceCents == 0 {
		t.Fatal("provider should be paid after balance collected")
	}
}
