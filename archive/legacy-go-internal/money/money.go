// Package money: all money is integer cents. No floats anywhere near money.
package money

import (
	"fmt"
	"math"
)

type Cents int64

func C(v int64) Cents        { return Cents(v) }
func FromDollars(d float64) Cents { return Cents(math.Round(d * 100)) }

func (c Cents) String() string {
	neg := c < 0
	a := c
	if neg {
		a = -c
	}
	intPart := a / 100
	frac := fmt.Sprintf("%02d", a%100)
	// thousands separators
	s := fmt.Sprintf("%d", intPart)
	if intPart >= 1000 {
		withCommas := ""
		for i, r := range s {
			if i > 0 && (len(s)-i)%3 == 0 {
				withCommas += ","
			}
			withCommas += string(r)
		}
		s = withCommas
	}
	out := s + "." + frac
	if neg {
		out = "-" + out
	}
	return out
}

func (c Cents) Format() string {
	if c < 0 {
		return "-$" + (-c).String()
	}
	return "$" + c.String()
}

func Pct(amount Cents, basisPoints int) Cents {
	// basisPoints: 2000 = 20%
	return Cents(int64(math.Round(float64(amount) * float64(basisPoints) / 10000.0)))
}

// RoundToDollar rounds cents to the nearest whole dollar (used for travel fees).
func RoundToDollar(c Cents) Cents { return Cents(math.Round(float64(c)/100.0)) * 100 }

// ProcessingFee: 2.9% + $0.30 per charge (standard Stripe-style).
func ProcessingFee(amount Cents) Cents {
	f := Pct(amount, 290) + 30
	return f
}

// --- Fee engine (defaults mirror admin settings; engine takes values as args) ---

type BookingMath struct {
	ServiceCents Cents
	AddonsCents  Cents
	TravelCents  Cents
	DepositPct   int // basis points, e.g. 3000 = 30%
	CommissionPct int // basis points, e.g. 2000 = 20%
}

type Breakdown struct {
	Subtotal    Cents // service + addons
	Total       Cents // subtotal + travel
	Deposit     Cents // pct of subtotal (travel excluded)
	Balance     Cents // total - deposit
	Commission  Cents // pct of subtotal
	Processing  Cents // processing on deposit (charged at request)
	BalanceProcessing Cents // processing on balance charge
}

func ComputeBooking(b BookingMath) Breakdown {
	subtotal := b.ServiceCents + b.AddonsCents
	deposit := Pct(subtotal, b.DepositPct)
	total := subtotal + b.TravelCents
	balance := total - deposit
	comm := Pct(subtotal, b.CommissionPct)
	return Breakdown{
		Subtotal: subtotal, Total: total, Deposit: deposit, Balance: balance,
		Commission: comm,
		Processing: ProcessingFee(deposit),
		BalanceProcessing: ProcessingFee(balance),
	}
}

// TravelFee: fee = max(0, dist_km - free_km) * per_km_rate, rounded to whole dollar.
func TravelFee(distKm, freeKm float64, perKmRateCents Cents) Cents {
	extra := distKm - freeKm
	if extra <= 0 {
		return 0
	}
	return RoundToDollar(Cents(int64(math.Round(extra * float64(perKmRateCents)))))
}

// ClientCancelRefund: >=24h => full deposit back; <24h => 50% refunded, 50% to provider.
// hoursBefore is hours until scheduled start (may be negative).
func ClientCancelRefund(deposit Cents, hoursBefore float64) (clientRefund, providerComp Cents) {
	if hoursBefore >= 24 {
		return deposit, 0
	}
	comp := deposit / 2
	return deposit - comp, comp
}
