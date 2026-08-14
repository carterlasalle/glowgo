package money

import "testing"

func TestPct(t *testing.T) {
	cases := []struct {
		amount Cents
		bp     int
		want   Cents
	}{
		{6500, 2000, 1300},   // 20% of $65
		{6500, 3000, 1950},   // 30% of $65
		{4567, 3000, 1370},   // 30% of $45.67 = 13.701 → 13.70 (half away from zero)
		{4500, 290, 131},     // 2.9% of $45 = 1.305 → 1.31
		{123, 290, 4},        // 2.9% of $1.23 = 0.03567 → 0.04
		{100, 2000, 20},      // 20% of $1
	}
	for _, c := range cases {
		if got := Pct(c.amount, c.bp); got != c.want {
			t.Errorf("Pct(%d, %d) = %d, want %d", c.amount, c.bp, got, c.want)
		}
	}
}

func TestComputeBooking(t *testing.T) {
	// Signature Glow $65 + Face addon $15, travel $6, 30% deposit, 20% commission
	b := ComputeBooking(BookingMath{
		ServiceCents: 6500, AddonsCents: 1500, TravelCents: 600,
		DepositPct: 3000, CommissionPct: 2000,
	})
	if b.Subtotal != 8000 {
		t.Errorf("subtotal = %d, want 8000", b.Subtotal)
	}
	if b.Total != 8600 {
		t.Errorf("total = %d, want 8600", b.Total)
	}
	if b.Deposit != 2400 { // 30% of 8000
		t.Errorf("deposit = %d, want 2400", b.Deposit)
	}
	if b.Balance != 6200 { // 8600-2400
		t.Errorf("balance = %d, want 6200", b.Balance)
	}
	if b.Commission != 1600 {
		t.Errorf("commission = %d, want 1600", b.Commission)
	}
	if b.Processing != 100 { // 2.9% of 2400 = 69.6→70 + 30 = 100
		t.Errorf("processing = %d, want 100", b.Processing)
	}
}

func TestTravelFee(t *testing.T) {
	cases := []struct {
		dist, free float64
		rate       Cents
		want       Cents
	}{
		{3, 5, 250, 0},     // inside free radius
		{10, 5, 250, 1300}, // 5km * $2.50 = $12.50 → $13 (round to whole dollar)
		{10.4, 5, 200, 1100},
		{0, 5, 999, 0},
	}
	for _, c := range cases {
		if got := TravelFee(c.dist, c.free, c.rate); got != c.want {
			t.Errorf("TravelFee(%.1f, %.1f, %d) = %d, want %d", c.dist, c.free, c.rate, got, c.want)
		}
	}
}

func TestClientCancelRefund(t *testing.T) {
	dep := Cents(2400)
	if r, c := ClientCancelRefund(dep, 30); r != 2400 || c != 0 {
		t.Errorf(">=24h: got %d/%d, want 2400/0", r, c)
	}
	if r, c := ClientCancelRefund(dep, 23.9); r != 1200 || c != 1200 {
		t.Errorf("<24h: got %d/%d, want 1200/1200", r, c)
	}
	if r, c := ClientCancelRefund(dep, -1); r != 1200 || c != 1200 {
		t.Errorf("past start: got %d/%d, want 1200/1200", r, c)
	}
	if r, c := ClientCancelRefund(1, 1); r != 1 || c != 0 { // 1 cent deposit: client keeps the penny
		t.Errorf("tiny deposit: got %d/%d, want 1/0", r, c)
	}
}

func TestFormat(t *testing.T) {
	if s := Cents(123456).Format(); s != "$1,234.56" {
		t.Errorf("Format = %q", s)
	}
	if s := Cents(-50).Format(); s != "-$0.50" {
		t.Errorf("negative Format = %q", s)
	}
}
