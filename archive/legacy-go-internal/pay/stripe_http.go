package pay

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// tinyStripeResp: minimal response wrapper used by the Stripe adapter.
type tinyStripeResp struct {
	status int
	body   []byte
	obj    map[string]any
}

func (r *tinyStripeResp) Close()                     {}
func (r *tinyStripeResp) StatusCode() int            { return r.status }
func (r *tinyStripeResp) Body() string               { return string(r.body) }
func (r *tinyStripeResp) JSON() map[string]any       { return r.obj }

func (g *StripeGateway) post(ctx context.Context, u, body, idemKey string) (*tinyStripeResp, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u, strings.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Authorization", "Bearer "+g.Key)
	if idemKey != "" {
		req.Header.Set("Idempotency-Key", idemKey)
	}
	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	out := &tinyStripeResp{status: resp.StatusCode, body: raw, obj: map[string]any{}}
	_ = json.Unmarshal(raw, &out.obj)
	return out, nil
}

func urlEscape(s string) string { return url.QueryEscape(s) }
