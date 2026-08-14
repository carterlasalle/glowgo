package store

import "encoding/json"

type User struct {
	ID           int64  `json:"id"`
	Email        string `json:"email"`
	Phone        string `json:"phone"`
	PasswordHash string `json:"-"`
	Name         string `json:"name"`
	Role         string `json:"role"`
	Status       string `json:"status"`
	AgeConfirmed int    `json:"age_confirmed"`
	CreatedAt    string `json:"created_at"`
	UpdatedAt    string `json:"updated_at"`
}

type ClientProfile struct {
	UserID         int64   `json:"user_id"`
	SkinTone       string  `json:"skin_tone"`
	GlowLevel      string  `json:"glow_level"`
	Sensitivities  string  `json:"sensitivities"`
	DefaultAddress string  `json:"default_address"`
	DefaultLat     float64 `json:"default_lat"`
	DefaultLng     float64 `json:"default_lng"`
	CreditCents    int64   `json:"credit_cents"`
	ReferralCode   string  `json:"referral_code"`
	ReferredBy     string  `json:"referred_by"`
	CancelCount    int     `json:"cancel_count"`
}

type ProviderProfile struct {
	UserID           int64   `json:"user_id"`
	BusinessName     string  `json:"business_name"`
	Tagline          string  `json:"tagline"`
	Bio              string  `json:"bio"`
	PhotoURL         string  `json:"photo_url"`
	Portfolio        string  `json:"portfolio"` // JSON array
	LicenseType      string  `json:"license_type"`
	LicenseNumber    string  `json:"license_number"`
	LicenseState     string  `json:"license_state"`
	InsuranceCarrier string  `json:"insurance_carrier"`
	InsurancePolicy  string  `json:"insurance_policy"`
	InsuranceExpiry  string  `json:"insurance_expiry"`
	SanitationCert   string  `json:"sanitation_cert"`
	SanitationDate   string  `json:"sanitation_date"`
	VerifiedAt       *string `json:"verified_at"`
	VerificationNote string  `json:"verification_note"`
	Status           string  `json:"status"`
	RejectionReason  string  `json:"rejection_reason"`
	RadiusKm         float64 `json:"radius_km"`
	PerKmRateCents   int64   `json:"per_km_rate_cents"`
	BaseLat          float64 `json:"base_lat"`
	BaseLng          float64 `json:"base_lng"`
	BaseAddress      string  `json:"base_address"`
	BufferMinutes    int     `json:"buffer_minutes"`
	TravelSpeedKmh   float64 `json:"travel_speed_kmh"`
	PayoutBank       string  `json:"payout_bank"`
	ProviderTZ       string  `json:"provider_tz"`
	FreeRadiusKm     float64 `json:"free_radius_km"`
	AvgRating        float64 `json:"avg_rating"`
	RatingCount      int     `json:"rating_count"`
	BookingCount     int     `json:"booking_count"`
	Strikes          int     `json:"strikes"`
	CreatedAt        string  `json:"created_at"`
	UpdatedAt        string  `json:"updated_at"`
	DeclineCount     int     `json:"decline_count"`
}

func (p *ProviderProfile) PortfolioList() []string {
	var out []string
	_ = json.Unmarshal([]byte(p.Portfolio), &out)
	return out
}

type Service struct {
	ID              int64  `json:"id"`
	ProviderID      int64  `json:"provider_id"`
	Name            string `json:"name"`
	Description     string `json:"description"`
	DurationMinutes int    `json:"duration_minutes"`
	PriceCents      int64  `json:"price_cents"`
	Active          int    `json:"active"`
	CreatedAt       string `json:"created_at"`
	PrepGuide       string `json:"prep_guide"`
}

type Addon struct {
	ID              int64  `json:"id"`
	ProviderID      int64  `json:"provider_id"`
	Name            string `json:"name"`
	PriceCents      int64  `json:"price_cents"`
	DurationMinutes int    `json:"duration_minutes"`
	Active          int    `json:"active"`
	CreatedAt       string `json:"created_at"`
}

type AvailRule struct {
	ID          int64 `json:"id"`
	ProviderID  int64 `json:"provider_id"`
	Dow         int   `json:"dow"`
	StartMinute int   `json:"start_minute"`
	EndMinute   int   `json:"end_minute"`
	Active      int   `json:"active"`
}

type AvailOverride struct {
	ID          int64  `json:"id"`
	ProviderID  int64  `json:"provider_id"`
	Date        string `json:"date"` // YYYY-MM-DD
	Kind        string `json:"kind"` // open|blocked
	StartMinute *int   `json:"start_minute"`
	EndMinute   *int   `json:"end_minute"`
}

type Booking struct {
	ID                 int64   `json:"id"`
	Ref                string  `json:"ref"`
	IdemKey            string  `json:"-"`
	ClientID           int64   `json:"client_id"`
	ProviderID         int64   `json:"provider_id"`
	ServiceID          int64   `json:"service_id"`
	AddonIDs           string  `json:"-"`
	Status             string  `json:"status"`
	ScheduledStart     string  `json:"scheduled_start"`
	ScheduledEnd       string  `json:"scheduled_end"`
	DurationMinutes    int     `json:"duration_minutes"`
	Address            string  `json:"address"`
	Lat                float64 `json:"lat"`
	Lng                float64 `json:"lng"`
	Notes              string  `json:"notes"`
	ClientTZ           string  `json:"client_tz"`
	DistanceKm         float64 `json:"distance_km"`
	TravelFeeCents     int64   `json:"travel_fee_cents"`
	ServicePriceCents  int64   `json:"service_price_cents"`
	AddonsPriceCents   int64   `json:"addons_price_cents"`
	SubtotalCents      int64   `json:"subtotal_cents"`
	TotalCents         int64   `json:"total_cents"`
	DepositCents       int64   `json:"deposit_cents"`
	BalanceCents       int64   `json:"balance_cents"`
	CommissionCents    int64   `json:"commission_cents"`
	ProcessingCents    int64   `json:"processing_cents"`
	ProviderShareCents int64   `json:"provider_share_cents"`
	TipCents           int64   `json:"tip_cents"`
	CreditAppliedCents int64   `json:"credit_applied_cents"`
	CancelReason       string  `json:"cancel_reason"`
	CancelledBy        string  `json:"cancelled_by"`
	CancelledAt        *string `json:"cancelled_at"`
	ExpiresAt          *string `json:"expires_at"`
	StartedAt          *string `json:"started_at"`
	CompletedAt        *string `json:"completed_at"`
	ReviewedAt         *string `json:"reviewed_at"`
	BalancePaid        int     `json:"balance_paid"`
	ConfirmCode        string  `json:"-"`
	BalancePending     int     `json:"balance_pending"`
	CreatedAt          string  `json:"created_at"`
	UpdatedAt          string  `json:"updated_at"`

	// Joined (display)
	ClientName    string  `json:"client_name,omitempty"`
	ProviderName  string  `json:"provider_name,omitempty"`
	BusinessName  string  `json:"business_name,omitempty"`
	ServiceName   string  `json:"service_name,omitempty"`
	ProviderPhoto string  `json:"provider_photo,omitempty"`
	AvgRating     float64 `json:"avg_rating,omitempty"`
	ClientPhone   string  `json:"client_phone,omitempty"`
}

func (b *Booking) AddonIDList() []int64 {
	var out []int64
	_ = json.Unmarshal([]byte(b.AddonIDs), &out)
	return out
}

type Payment struct {
	ID          int64  `json:"id"`
	BookingID   int64  `json:"booking_id"`
	Kind        string `json:"kind"`
	AmountCents int64  `json:"amount_cents"`
	Status      string `json:"status"`
	Gateway     string `json:"gateway"`
	GatewayRef  string `json:"gateway_ref"`
	IdemKey     string `json:"-"`
	CreatedAt   string `json:"created_at"`
}

type Review struct {
	ID         int64   `json:"id"`
	BookingID  int64   `json:"booking_id"`
	ClientID   int64   `json:"client_id"`
	ProviderID int64   `json:"provider_id"`
	Rating     int     `json:"rating"`
	Title      string  `json:"title"`
	Body       string  `json:"body"`
	Tags       string  `json:"-"`
	PhotoURL   string  `json:"photo_url"`
	Status     string  `json:"status"`
	Flagged    int     `json:"flagged"`
	Reply      string  `json:"reply"`
	ReplyAt    *string `json:"reply_at"`
	CreatedAt  string  `json:"created_at"`

	ClientName   string `json:"client_name,omitempty"`
	BookingRef   string `json:"booking_ref,omitempty"`
	ServiceName  string `json:"service_name,omitempty"`
}

func (r *Review) TagList() []string {
	var out []string
	_ = json.Unmarshal([]byte(r.Tags), &out)
	return out
}

type Message struct {
	ID        int64  `json:"id"`
	BookingID int64  `json:"booking_id"`
	SenderID  int64  `json:"sender_id"`
	Kind      string `json:"kind"`
	Body      string `json:"body"`
	ReadAt    *string `json:"read_at"`
	CreatedAt string `json:"created_at"`
	SenderName string `json:"sender_name,omitempty"`
}

type Notification struct {
	ID        int64  `json:"id"`
	UserID    int64  `json:"user_id"`
	Kind      string `json:"kind"`
	Title     string `json:"title"`
	Body      string `json:"body"`
	Link      string `json:"link"`
	ReadAt    *string `json:"read_at"`
	CreatedAt string `json:"created_at"`
}

type Dispute struct {
	ID          int64  `json:"id"`
	BookingID   int64  `json:"booking_id"`
	OpenedBy    int64  `json:"opened_by"`
	Reason      string `json:"reason"`
	Status      string `json:"status"`
	Resolution  string `json:"resolution"`
	RefundCents int64  `json:"refund_cents"`
	Notes       string `json:"notes"`
	CreatedAt   string `json:"created_at"`
	ResolvedAt  *string `json:"resolved_at"`
	BookingRef  string `json:"booking_ref,omitempty"`
	ClientName  string `json:"client_name,omitempty"`
	ProviderName string `json:"provider_name,omitempty"`
}

type Report struct {
	ID         int64  `json:"id"`
	ReporterID int64  `json:"reporter_id"`
	BookingID  *int64 `json:"booking_id"`
	ProviderID *int64 `json:"provider_id"`
	TargetType string `json:"target_type"`
	TargetID   int64  `json:"target_id"`
	Reason     string `json:"reason"`
	Details    string `json:"details"`
	Status     string `json:"status"`
	Resolution string `json:"resolution"`
	CreatedAt  string `json:"created_at"`
	ReporterName string `json:"reporter_name,omitempty"`
}

type Wallet struct {
	ProviderID   int64 `json:"provider_id"`
	BalanceCents int64 `json:"balance_cents"`
	HeldCents    int64 `json:"held_cents"`
}

type Payout struct {
	ID          int64  `json:"id"`
	ProviderID  int64  `json:"provider_id"`
	AmountCents int64  `json:"amount_cents"`
	Status      string `json:"status"`
	PeriodStart string `json:"period_start"`
	PeriodEnd   string `json:"period_end"`
	Method      string `json:"method"`
	GatewayRef  string `json:"gateway_ref"`
	CreatedAt   string `json:"created_at"`
	PaidAt      *string `json:"paid_at"`
	ProviderName string `json:"provider_name,omitempty"`
	BusinessName string `json:"business_name,omitempty"`
}

type AuditEntry struct {
	ID         int64  `json:"id"`
	ActorID    int64  `json:"actor_id"`
	ActorRole  string `json:"actor_role"`
	Action     string `json:"action"`
	TargetType string `json:"target_type"`
	TargetID   int64  `json:"target_id"`
	Detail     string `json:"detail"`
	IP         string `json:"ip"`
	CreatedAt  string `json:"created_at"`
	ActorEmail string `json:"actor_email,omitempty"`
}

type ProviderCard struct { // search result row
	UserID       int64   `json:"user_id"`
	BusinessName string  `json:"business_name"`
	Tagline      string  `json:"tagline"`
	PhotoURL     string  `json:"photo_url"`
	AvgRating    float64 `json:"avg_rating"`
	RatingCount  int     `json:"rating_count"`
	Lat          float64 `json:"lat"`
	Lng          float64 `json:"lng"`
	DistanceKm   float64 `json:"distance_km"`
	PriceFrom    int64   `json:"price_from"`
	NextSlot     string  `json:"next_slot"` // RFC3339 or ""
	BookingCount int     `json:"booking_count"`
	Verified     bool    `json:"verified"`
}

type Referral struct {
	ID              int64  `json:"id"`
	Code            string `json:"code"`
	ReferrerID      int64  `json:"referrer_id"`
	ReferredUserID  int64  `json:"referred_user_id"`
	Status          string `json:"status"`
	CreatedAt       string `json:"created_at"`
	RewardedAt      *string `json:"rewarded_at"`
}

type LedgerRow struct {
	ID          int64  `json:"id"`
	UserID      *int64 `json:"user_id"`
	BookingID   *int64 `json:"booking_id"`
	Kind        string `json:"kind"`
	AmountCents int64  `json:"amount_cents"`
	Memo        string `json:"memo"`
	CreatedAt   string `json:"created_at"`
}

type DashboardStats struct {
	GMV30d           int64 `json:"gmv_30d"`
	Bookings30d      int   `json:"bookings_30d"`
	ActiveProviders  int   `json:"active_providers"`
	ClientCount      int   `json:"client_count"`
	Commission30d    int64 `json:"commission_30d"`
	PendingProviders int   `json:"pending_providers"`
	OpenDisputes     int   `json:"open_disputes"`
	OpenReports      int   `json:"open_reports"`
	GMVToday         int64 `json:"gmv_today"`
	GMVWeek          int64 `json:"gmv_week"`
	ConversionApps   int   `json:"conversion_apps"`
	ConversionApproved int `json:"conversion_approved"`
	ConversionBooked int   `json:"conversion_booked"`
}
