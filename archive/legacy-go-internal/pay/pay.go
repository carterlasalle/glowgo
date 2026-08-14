// Package pay: payment gateway abstraction. SimulatedGateway for dev/E2E
// (deterministic, idempotent); StripeGateway for production (test mode keys).
package pay

import (
	"context"
	"errors"
	"fmt"
	"sync"

	"glowgo/internal/money"
)

var (
	ErrCardDeclined = errors.New("card declined")
	ErrDuplicate    = errors.New("duplicate idempotency key")
)

type ChargeReq struct {
	AmountCents money.Cents
	Currency    string // default usd
	Description string
	IdemKey     string // must be unique; replay returns same result
}

type ChargeResult struct {
	GatewayRef string
	AmountCents money.Cents
}

type RefundReq struct {
	GatewayRef string
	AmountCents money.Cents // <= original
	IdemKey    string
}

type Gateway interface {
	Name() string
	Charge(ctx context.Context, req ChargeReq) (*ChargeResult, error)
	Refund(ctx context.Context, req RefundReq) error
}

// --- Simulated gateway: in-memory, idempotent, always succeeds unless FailNext set. ---

type SimulatedGateway struct {
	mu       sync.Mutex
	charges  map[string]*ChargeResult
	refunds  map[string]bool
	failNext map[string]bool // idem keys that should fail (for E2E failure paths)
	seq      int
}

func NewSimulated() *SimulatedGateway {
	return &SimulatedGateway{
		charges:  map[string]*ChargeResult{},
		refunds:  map[string]bool{},
		failNext: map[string]bool{},
	}
}

func (g *SimulatedGateway) Name() string { return "simulated" }

func (g *SimulatedGateway) Charge(ctx context.Context, req ChargeReq) (*ChargeResult, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if req.IdemKey == "" {
		return nil, errors.New("idempotency key required")
	}
	if r, ok := g.charges[req.IdemKey]; ok {
		return r, nil
	}
	if g.failNext[req.IdemKey] {
		delete(g.failNext, req.IdemKey)
		return nil, ErrCardDeclined
	}
	g.seq++
	ref := fmt.Sprintf("sim_ch_%06d", g.seq)
	r := &ChargeResult{GatewayRef: ref, AmountCents: req.AmountCents}
	g.charges[req.IdemKey] = r
	return r, nil
}

func (g *SimulatedGateway) Refund(ctx context.Context, req RefundReq) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	if req.IdemKey == "" {
		return errors.New("idempotency key required")
	}
	if g.refunds[req.IdemKey] {
		return nil
	}
	g.refunds[req.IdemKey] = true
	return nil
}

// FailCharge marks an idem key to decline once (test hook).
func (g *SimulatedGateway) FailCharge(idemKey string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.failNext[idemKey] = true
}

// --- Stripe adapter (real production path; uses STRIPE_SECRET_KEY) ---
// Implemented against Stripe's API via net/http to keep deps zero.
type StripeGateway struct {
	Key string
}

func NewStripe(key string) *StripeGateway { return &StripeGateway{Key: key} }

func (g *StripeGateway) Name() string { return "stripe" }

func (g *StripeGateway) Charge(ctx context.Context, req ChargeReq) (*ChargeResult, error) {
	// PaymentIntent create + confirm in test/live mode.
	body := fmt.Sprintf(
		"amount=%d&currency=%s&payment_method_types[]=card&confirm=true&automatic_payment_methods[enabled]=true&description=%s",
		req.AmountCents, "usd", urlEscape(req.Description))
	resp, err := g.post(ctx, "https://api.stripe.com/v1/payment_intents", body, req.IdemKey)
	if err != nil {
		return nil, err
	}
	defer resp.Close()
	if resp.StatusCode()/100 != 2 {
		return nil, fmt.Errorf("stripe charge failed: %s", resp.Body())
	}
	pi := resp.JSON()
	ref, _ := pi["id"].(string)
	am, _ := pi["amount"].(float64)
	return &ChargeResult{GatewayRef: ref, AmountCents: money.Cents(int64(am))}, nil
}

func (g *StripeGateway) Refund(ctx context.Context, req RefundReq) error {
	body := fmt.Sprintf("payment_intent=%s&amount=%d", req.GatewayRef, req.AmountCents)
	resp, err := g.post(ctx, "https://api.stripe.com/v1/refunds", body, req.IdemKey)
	if err != nil {
		return err
	}
	defer resp.Close()
	if resp.StatusCode()/100 != 2 {
		return fmt.Errorf("stripe refund failed: %s", resp.Body())
	}
	return nil
}
