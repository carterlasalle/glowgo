package store

import (
	"database/sql"
	"sort"
	"strings"
	"time"

	"glowgo/internal/geo"
	"glowgo/internal/sched"
)

// --- Search ---

type SearchFilters struct {
	Lat, Lng       float64
	RadiusKm       float64
	MinRating      float64
	MaxPriceCents  int64
	ServiceID      int64
	HasServiceName string
}

func (s *Store) SearchProviders(f SearchFilters) ([]ProviderCard, error) {
	q := `SELECT pp.user_id, pp.business_name, pp.tagline, pp.photo_url, pp.avg_rating, pp.rating_count,
		pp.base_lat, pp.base_lng, pp.booking_count, pp.verified_at,
		(SELECT MIN(price_cents) FROM services sv WHERE sv.provider_id=pp.user_id AND sv.active=1) AS price_from
		FROM provider_profiles pp WHERE pp.status='approved'`
	var conds []string
	var args []any
	if f.MinRating > 0 {
		conds = append(conds, "pp.avg_rating >= ?")
		args = append(args, f.MinRating)
	}
	if f.MaxPriceCents > 0 {
		conds = append(conds, "price_from <= ?")
		args = append(args, f.MaxPriceCents)
	}
	if f.ServiceID > 0 {
		conds = append(conds, "EXISTS (SELECT 1 FROM services sv WHERE sv.provider_id=pp.user_id AND sv.id=? AND sv.active=1)")
		args = append(args, f.ServiceID)
	}
	if f.HasServiceName != "" {
		conds = append(conds, "EXISTS (SELECT 1 FROM services sv WHERE sv.provider_id=pp.user_id AND sv.active=1 AND LOWER(sv.name) LIKE ?)")
		args = append(args, "%"+strings.ToLower(f.HasServiceName)+"%")
	}
	if len(conds) > 0 {
		q += " AND " + strings.Join(conds, " AND ")
	}
	rows, err := s.DB.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ProviderCard
	for rows.Next() {
		var c ProviderCard
		var verified sql.NullString
		if err := rows.Scan(&c.UserID, &c.BusinessName, &c.Tagline, &c.PhotoURL, &c.AvgRating, &c.RatingCount,
			&c.Lat, &c.Lng, &c.BookingCount, &verified, &c.PriceFrom); err != nil {
			return nil, err
		}
		c.Verified = verified.Valid
		c.DistanceKm = geo.HaversineKm(f.Lat, f.Lng, c.Lat, c.Lng)
		if c.DistanceKm <= f.RadiusKm {
			out = append(out, c)
		}
	}
	return out, nil
}

// NextSlot computes the earliest available slot start for a provider (next 14 days).
func (s *Store) NextSlot(providerID int64, now time.Time, leadMin, bufferMin int, speedKmh float64) (time.Time, error) {
	var pp ProviderProfile
	err := s.DB.QueryRow(`SELECT user_id, provider_tz, buffer_minutes, travel_speed_kmh, base_lat, base_lng FROM provider_profiles WHERE user_id=?`, providerID).Scan(
		&pp.UserID, &pp.ProviderTZ, &pp.BufferMinutes, &pp.TravelSpeedKmh, &pp.BaseLat, &pp.BaseLng)
	if err != nil {
		return time.Time{}, err
	}
	rules, _ := s.AvailRules(providerID)
	overrides, _ := s.AvailOverrides(providerID)
	existing, _ := s.ActiveBookings(providerID)
	loc := sched.ProviderLoc(pp.ProviderTZ)
	eng := &sched.Engine{}
	for d := 0; d < 14; d++ {
		day := now.In(loc).AddDate(0, 0, d)
		windows := sched.OpenWindows(schedRules(rules), schedOverrides(overrides), loc, day)
		slots := eng.Slots(windows, 30, bufferMin, leadMin, schedExisting(existing), pp.BaseLat, pp.BaseLng, speedKmh)
		if len(slots) > 0 {
			return slots[0], nil
		}
	}
	return time.Time{}, sql.ErrNoRows
}

func schedRules(rs []AvailRule) []sched.Rule {
	out := make([]sched.Rule, 0, len(rs))
	for _, r := range rs {
		out = append(out, sched.Rule{Dow: r.Dow, StartMinute: r.StartMinute, EndMinute: r.EndMinute, Active: r.Active == 1})
	}
	return out
}

func schedOverrides(os []AvailOverride) []sched.Override {
	out := make([]sched.Override, 0, len(os))
	for _, o := range os {
		out = append(out, sched.Override{Date: o.Date, Kind: o.Kind, StartMinute: o.StartMinute, EndMinute: o.EndMinute})
	}
	return out
}

func schedExisting(bs []Booking) []sched.ExistingBooking {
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

func (s *Store) AvailRules(providerID int64) ([]AvailRule, error) {
	rows, err := s.DB.Query(`SELECT id, provider_id, dow, start_minute, end_minute, active FROM availability_rules WHERE provider_id=? AND active=1`, providerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AvailRule
	for rows.Next() {
		var r AvailRule
		if err := rows.Scan(&r.ID, &r.ProviderID, &r.Dow, &r.StartMinute, &r.EndMinute, &r.Active); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, nil
}

func (s *Store) AvailOverrides(providerID int64) ([]AvailOverride, error) {
	rows, err := s.DB.Query(`SELECT id, provider_id, date, kind, start_minute, end_minute FROM avail_overrides WHERE provider_id=?`, providerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AvailOverride
	for rows.Next() {
		var o AvailOverride
		if err := rows.Scan(&o.ID, &o.ProviderID, &o.Date, &o.Kind, &o.StartMinute, &o.EndMinute); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, nil
}

func (s *Store) ActiveBookings(providerID int64) ([]Booking, error) {
	rows, err := s.DB.Query(`SELECT id, provider_id, status, scheduled_start, scheduled_end, lat, lng FROM bookings
		WHERE provider_id=? AND status IN ('requested','confirmed','in_progress')`, providerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Booking
	for rows.Next() {
		var b Booking
		if err := rows.Scan(&b.ID, &b.ProviderID, &b.Status, &b.ScheduledStart, &b.ScheduledEnd, &b.Lat, &b.Lng); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, nil
}

// --- listings ---

func (s *Store) UserByEmail(email string) (*User, error) {
	u := &User{}
	err := s.DB.QueryRow(`SELECT id, email, phone, password_hash, name, role, status, age_confirmed, created_at, updated_at FROM users WHERE email=? COLLATE NOCASE`, email).Scan(
		&u.ID, &u.Email, &u.Phone, &u.PasswordHash, &u.Name, &u.Role, &u.Status, &u.AgeConfirmed, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return u, nil
}

func (s *Store) UserByID(id int64) (*User, error) {
	u := &User{}
	err := s.DB.QueryRow(`SELECT id, email, phone, password_hash, name, role, status, age_confirmed, created_at, updated_at FROM users WHERE id=?`, id).Scan(
		&u.ID, &u.Email, &u.Phone, &u.PasswordHash, &u.Name, &u.Role, &u.Status, &u.AgeConfirmed, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return u, nil
}

func (s *Store) ClientProfile(userID int64) (*ClientProfile, error) {
	p := &ClientProfile{}
	err := s.DB.QueryRow(`SELECT user_id, skin_tone, glow_level, sensitivities, default_address, default_lat, default_lng,
		credit_cents, referral_code, referred_by, cancel_count FROM client_profiles WHERE user_id=?`, userID).Scan(
		&p.UserID, &p.SkinTone, &p.GlowLevel, &p.Sensitivities, &p.DefaultAddress, &p.DefaultLat, &p.DefaultLng,
		&p.CreditCents, &p.ReferralCode, &p.ReferredBy, &p.CancelCount)
	if err != nil {
		return nil, err
	}
	return p, nil
}

func (s *Store) ProviderProfile(userID int64) (*ProviderProfile, error) {
	p := &ProviderProfile{}
	err := s.DB.QueryRow(`SELECT * FROM provider_profiles WHERE user_id=?`, userID).Scan(
		&p.UserID, &p.BusinessName, &p.Tagline, &p.Bio, &p.PhotoURL, &p.Portfolio, &p.LicenseType,
		&p.LicenseNumber, &p.LicenseState, &p.InsuranceCarrier, &p.InsurancePolicy, &p.InsuranceExpiry,
		&p.SanitationCert, &p.SanitationDate, &p.VerifiedAt, &p.VerificationNote, &p.Status,
		&p.RejectionReason, &p.RadiusKm, &p.PerKmRateCents, &p.BaseLat, &p.BaseLng, &p.BaseAddress,
		&p.BufferMinutes, &p.TravelSpeedKmh, &p.PayoutBank, &p.AvgRating, &p.RatingCount, &p.BookingCount,
		&p.Strikes, &p.CreatedAt, &p.UpdatedAt, &p.ProviderTZ, &p.FreeRadiusKm, &p.DeclineCount)
	if err != nil {
		return nil, err
	}
	return p, nil
}

func (s *Store) Services(providerID int64) ([]Service, error) {
	rows, err := s.DB.Query(`SELECT id, provider_id, name, description, duration_minutes, price_cents, active, created_at, prep_guide FROM services WHERE provider_id=? ORDER BY price_cents`, providerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Service
	for rows.Next() {
		var sv Service
		if err := rows.Scan(&sv.ID, &sv.ProviderID, &sv.Name, &sv.Description, &sv.DurationMinutes, &sv.PriceCents, &sv.Active, &sv.CreatedAt, &sv.PrepGuide); err != nil {
			return nil, err
		}
		out = append(out, sv)
	}
	return out, nil
}

func (s *Store) Addons(providerID int64) ([]Addon, error) {
	rows, err := s.DB.Query(`SELECT id, provider_id, name, price_cents, duration_minutes, active, created_at FROM addons WHERE provider_id=? ORDER BY price_cents`, providerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Addon
	for rows.Next() {
		var a Addon
		if err := rows.Scan(&a.ID, &a.ProviderID, &a.Name, &a.PriceCents, &a.DurationMinutes, &a.Active, &a.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, nil
}

func (s *Store) ServiceByID(id int64) (*Service, error) {
	sv := &Service{}
	err := s.DB.QueryRow(`SELECT id, provider_id, name, description, duration_minutes, price_cents, active, created_at, prep_guide FROM services WHERE id=?`, id).Scan(
		&sv.ID, &sv.ProviderID, &sv.Name, &sv.Description, &sv.DurationMinutes, &sv.PriceCents, &sv.Active, &sv.CreatedAt, &sv.PrepGuide)
	if err != nil {
		return nil, err
	}
	return sv, nil
}

// --- bookings ---

func (s *Store) ClientBookings(clientID int64, limit int) ([]Booking, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := s.DB.Query(`SELECT `+bookingCols+`
		FROM bookings b JOIN users cu ON cu.id=b.client_id JOIN users pu ON pu.id=b.provider_id
		LEFT JOIN provider_profiles pp ON pp.user_id=b.provider_id LEFT JOIN services sv ON sv.id=b.service_id
		WHERE b.client_id=? ORDER BY b.scheduled_start DESC LIMIT ?`, clientID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanBookings(rows)
}

func (s *Store) ProviderBookings(providerID int64, statusFilter string) ([]Booking, error) {
	q := `SELECT ` + bookingCols + `
		FROM bookings b JOIN users cu ON cu.id=b.client_id JOIN users pu ON pu.id=b.provider_id
		LEFT JOIN provider_profiles pp ON pp.user_id=b.provider_id LEFT JOIN services sv ON sv.id=b.service_id
		WHERE b.provider_id=?`
	var args []any
	args = append(args, providerID)
	if statusFilter != "" && statusFilter != "all" {
		q += " AND b.status=?"
		args = append(args, statusFilter)
	}
	q += " ORDER BY b.scheduled_start DESC LIMIT 200"
	rows, err := s.DB.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanBookings(rows)
}

func (s *Store) BookingByID(id int64) (*Booking, error) {
	row := s.DB.QueryRow(`SELECT `+bookingCols+`
		FROM bookings b JOIN users cu ON cu.id=b.client_id JOIN users pu ON pu.id=b.provider_id
		LEFT JOIN provider_profiles pp ON pp.user_id=b.provider_id LEFT JOIN services sv ON sv.id=b.service_id
		WHERE b.id=?`, id)
	return scanBookingRow(row)
}

const bookingCols = `b.id, b.ref, b.client_id, b.provider_id, b.service_id, b.addon_ids, b.status,
	b.scheduled_start, b.scheduled_end, b.duration_minutes, b.address, b.lat, b.lng, b.notes, b.client_tz,
	b.distance_km, b.travel_fee_cents, b.service_price_cents, b.addons_price_cents, b.subtotal_cents, b.total_cents,
	b.deposit_cents, b.balance_cents, b.commission_cents, b.processing_cents, b.provider_share_cents, b.tip_cents,
	b.credit_applied_cents, b.cancel_reason, b.cancelled_by, b.cancelled_at, b.expires_at, b.started_at, b.completed_at,
	b.reviewed_at, b.balance_paid, b.created_at, b.updated_at,
	cu.name, pu.name, pp.business_name, sv.name, pp.photo_url, pp.avg_rating, cu.phone`

type scanner interface{ Scan(dest ...any) error }

func scanBookingRow(row scanner) (*Booking, error) {
	b := &Booking{}
	var cancelledAt, expiresAt, startedAt, completedAt, reviewedAt sql.NullString
	err := row.Scan(&b.ID, &b.Ref, &b.ClientID, &b.ProviderID, &b.ServiceID, &b.AddonIDs, &b.Status,
		&b.ScheduledStart, &b.ScheduledEnd, &b.DurationMinutes, &b.Address, &b.Lat, &b.Lng, &b.Notes, &b.ClientTZ,
		&b.DistanceKm, &b.TravelFeeCents, &b.ServicePriceCents, &b.AddonsPriceCents, &b.SubtotalCents, &b.TotalCents,
		&b.DepositCents, &b.BalanceCents, &b.CommissionCents, &b.ProcessingCents, &b.ProviderShareCents, &b.TipCents,
		&b.CreditAppliedCents, &b.CancelReason, &b.CancelledBy, &cancelledAt, &expiresAt, &startedAt, &completedAt,
		&reviewedAt, &b.BalancePaid, &b.CreatedAt, &b.UpdatedAt,
		&b.ClientName, &b.ProviderName, &b.BusinessName, &b.ServiceName, &b.ProviderPhoto, &b.AvgRating, &b.ClientPhone)
	if err != nil {
		return nil, err
	}
	setNullable(&b.CancelledAt, cancelledAt)
	setNullable(&b.ExpiresAt, expiresAt)
	setNullable(&b.StartedAt, startedAt)
	setNullable(&b.CompletedAt, completedAt)
	setNullable(&b.ReviewedAt, reviewedAt)
	return b, nil
}

func setNullable(dst **string, v sql.NullString) {
	if v.Valid {
		*dst = &v.String
	}
}

func scanBookings(rows *sql.Rows) ([]Booking, error) {
	var out []Booking
	for rows.Next() {
		b, err := scanBookingRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *b)
	}
	return out, rows.Err()
}

// --- reviews / messages ---

func (s *Store) ReviewsForProvider(providerID int64) ([]Review, error) {
	rows, err := s.DB.Query(`SELECT r.id, r.booking_id, r.client_id, r.provider_id, r.rating, r.title, r.body, r.tags, r.photo_url,
		r.status, r.flagged, r.reply, r.reply_at, r.created_at, cu.name, b.ref, sv.name
		FROM reviews r JOIN users cu ON cu.id=r.client_id JOIN bookings b ON b.id=r.booking_id
		LEFT JOIN services sv ON sv.id=b.service_id
		WHERE r.provider_id=? AND r.status='visible' ORDER BY r.created_at DESC`, providerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanReviews(rows)
}

func (s *Store) ReviewForBooking(bookingID int64) (*Review, error) {
	r := &Review{}
	var replyAt sql.NullString
	err := s.DB.QueryRow(`SELECT id, booking_id, client_id, provider_id, rating, title, body, tags, photo_url,
		status, flagged, reply, reply_at, created_at FROM reviews WHERE booking_id=?`, bookingID).Scan(
		&r.ID, &r.BookingID, &r.ClientID, &r.ProviderID, &r.Rating, &r.Title, &r.Body, &r.Tags, &r.PhotoURL,
		&r.Status, &r.Flagged, &r.Reply, &replyAt, &r.CreatedAt)
	if err != nil {
		return nil, err
	}
	setNullable(&r.ReplyAt, replyAt)
	return r, nil
}

func (s *Store) MessagesForBooking(bookingID int64) ([]Message, error) {
	rows, err := s.DB.Query(`SELECT m.id, m.booking_id, m.sender_id, m.kind, m.body, m.read_at, m.created_at, u.name
		FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.booking_id=? ORDER BY m.id ASC`, bookingID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Message
	for rows.Next() {
		var m Message
		var readAt sql.NullString
		if err := rows.Scan(&m.ID, &m.BookingID, &m.SenderID, &m.Kind, &m.Body, &readAt, &m.CreatedAt, &m.SenderName); err != nil {
			return nil, err
		}
		setNullable(&m.ReadAt, readAt)
		out = append(out, m)
	}
	return out, nil
}

func (s *Store) NotificationsForUser(userID int64) ([]Notification, error) {
	rows, err := s.DB.Query(`SELECT id, user_id, kind, title, body, link, read_at, created_at FROM notifications
		WHERE user_id=? ORDER BY id DESC LIMIT 50`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Notification
	for rows.Next() {
		var n Notification
		var readAt sql.NullString
		if err := rows.Scan(&n.ID, &n.UserID, &n.Kind, &n.Title, &n.Body, &n.Link, &readAt, &n.CreatedAt); err != nil {
			return nil, err
		}
		setNullable(&n.ReadAt, readAt)
		out = append(out, n)
	}
	return out, nil
}

func scanReviews(rows *sql.Rows) ([]Review, error) {
	var out []Review
	for rows.Next() {
		r := Review{}
		var replyAt sql.NullString
		if err := rows.Scan(&r.ID, &r.BookingID, &r.ClientID, &r.ProviderID, &r.Rating, &r.Title, &r.Body, &r.Tags, &r.PhotoURL,
			&r.Status, &r.Flagged, &r.Reply, &replyAt, &r.CreatedAt, &r.ClientName, &r.BookingRef, &r.ServiceName); err != nil {
			return nil, err
		}
		setNullable(&r.ReplyAt, replyAt)
		out = append(out, r)
	}
	return out, rows.Err()
}

// --- admin ---

func (s *Store) AllProviders(status string) ([]ProviderProfile, error) {
	q := `SELECT * FROM provider_profiles`
	var args []any
	if status != "" && status != "all" {
		q += " WHERE status=?"
		args = append(args, status)
	}
	q += " ORDER BY created_at DESC"
	rows, err := s.DB.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ProviderProfile
	for rows.Next() {
		p := ProviderProfile{}
		if err := rows.Scan(&p.UserID, &p.BusinessName, &p.Tagline, &p.Bio, &p.PhotoURL, &p.Portfolio, &p.LicenseType,
			&p.LicenseNumber, &p.LicenseState, &p.InsuranceCarrier, &p.InsurancePolicy, &p.InsuranceExpiry,
			&p.SanitationCert, &p.SanitationDate, &p.VerifiedAt, &p.VerificationNote, &p.Status,
			&p.RejectionReason, &p.RadiusKm, &p.PerKmRateCents, &p.BaseLat, &p.BaseLng, &p.BaseAddress,
			&p.BufferMinutes, &p.TravelSpeedKmh, &p.PayoutBank, &p.AvgRating, &p.RatingCount, &p.BookingCount,
			&p.Strikes, &p.CreatedAt, &p.UpdatedAt, &p.ProviderTZ, &p.FreeRadiusKm, &p.DeclineCount); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) SearchUsers(q string) ([]User, error) {
	rows, err := s.DB.Query(`SELECT id, email, phone, password_hash, name, role, status, age_confirmed, created_at, updated_at
		FROM users WHERE email LIKE ? OR name LIKE ? ORDER BY id DESC LIMIT 100`,
		"%"+q+"%", "%"+q+"%")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []User
	for rows.Next() {
		u := User{}
		if err := rows.Scan(&u.ID, &u.Email, &u.Phone, &u.PasswordHash, &u.Name, &u.Role, &u.Status, &u.AgeConfirmed, &u.CreatedAt, &u.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

func (s *Store) AllBookings(status string) ([]Booking, error) {
	q := `SELECT ` + bookingCols + `
		FROM bookings b JOIN users cu ON cu.id=b.client_id JOIN users pu ON pu.id=b.provider_id
		LEFT JOIN provider_profiles pp ON pp.user_id=b.provider_id LEFT JOIN services sv ON sv.id=b.service_id`
	var args []any
	if status != "" && status != "all" {
		q += " WHERE b.status=?"
		args = append(args, status)
	}
	q += " ORDER BY b.id DESC LIMIT 300"
	rows, err := s.DB.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanBookings(rows)
}

func (s *Store) OpenDisputes() ([]Dispute, error) {
	rows, err := s.DB.Query(`SELECT d.id, d.booking_id, d.opened_by, d.reason, d.status, d.resolution, d.refund_cents, d.notes,
		d.created_at, d.resolved_at, b.ref, cu.name, pu.name
		FROM disputes d JOIN bookings b ON b.id=d.booking_id JOIN users cu ON cu.id=b.client_id JOIN users pu ON pu.id=b.provider_id
		WHERE d.status='open' ORDER BY d.created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Dispute
	for rows.Next() {
		d := Dispute{}
		var resolvedAt sql.NullString
		if err := rows.Scan(&d.ID, &d.BookingID, &d.OpenedBy, &d.Reason, &d.Status, &d.Resolution, &d.RefundCents, &d.Notes,
			&d.CreatedAt, &resolvedAt, &d.BookingRef, &d.ClientName, &d.ProviderName); err != nil {
			return nil, err
		}
		setNullable(&d.ResolvedAt, resolvedAt)
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *Store) DisputeByID(id int64) (*Dispute, error) {
	d := &Dispute{}
	var resolvedAt sql.NullString
	err := s.DB.QueryRow(`SELECT d.id, d.booking_id, d.opened_by, d.reason, d.status, d.resolution, d.refund_cents, d.notes,
		d.created_at, d.resolved_at, b.ref, cu.name, pu.name
		FROM disputes d JOIN bookings b ON b.id=d.booking_id JOIN users cu ON cu.id=b.client_id JOIN users pu ON pu.id=b.provider_id
		WHERE d.id=?`, id).Scan(
		&d.ID, &d.BookingID, &d.OpenedBy, &d.Reason, &d.Status, &d.Resolution, &d.RefundCents, &d.Notes,
		&d.CreatedAt, &resolvedAt, &d.BookingRef, &d.ClientName, &d.ProviderName)
	if err != nil {
		return nil, err
	}
	setNullable(&d.ResolvedAt, resolvedAt)
	return d, nil
}

func (s *Store) OpenReports() ([]Report, error) {
	rows, err := s.DB.Query(`SELECT r.id, r.reporter_id, r.booking_id, r.provider_id, r.target_type, r.target_id, r.reason,
		r.details, r.status, r.resolution, r.created_at, u.name
		FROM reports r JOIN users u ON u.id=r.reporter_id WHERE r.status='open' ORDER BY r.created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Report
	for rows.Next() {
		rep := Report{}
		var bookingID, providerID sql.NullInt64
		if err := rows.Scan(&rep.ID, &rep.ReporterID, &bookingID, &providerID, &rep.TargetType, &rep.TargetID, &rep.Reason,
			&rep.Details, &rep.Status, &rep.Resolution, &rep.CreatedAt, &rep.ReporterName); err != nil {
			return nil, err
		}
		if bookingID.Valid {
			rep.BookingID = &bookingID.Int64
		}
		if providerID.Valid {
			rep.ProviderID = &providerID.Int64
		}
		out = append(out, rep)
	}
	return out, rows.Err()
}

func (s *Store) AllReviews(status string) ([]Review, error) {
	q := `SELECT r.id, r.booking_id, r.client_id, r.provider_id, r.rating, r.title, r.body, r.tags, r.photo_url,
		r.status, r.flagged, r.reply, r.reply_at, r.created_at, cu.name, b.ref, sv.name
		FROM reviews r JOIN users cu ON cu.id=r.client_id JOIN bookings b ON b.id=r.booking_id
		LEFT JOIN services sv ON sv.id=b.service_id`
	var args []any
	if status != "" && status != "all" {
		q += " WHERE r.status=?"
		args = append(args, status)
	}
	q += " ORDER BY r.id DESC LIMIT 300"
	rows, err := s.DB.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanReviews(rows)
}

func (s *Store) AllPayouts() ([]Payout, error) {
	rows, err := s.DB.Query(`SELECT p.id, p.provider_id, p.amount_cents, p.status, p.period_start, p.period_end, p.method,
		p.gateway_ref, p.created_at, p.paid_at, u.name, pp.business_name
		FROM payouts p JOIN users u ON u.id=p.provider_id LEFT JOIN provider_profiles pp ON pp.user_id=p.provider_id
		ORDER BY p.id DESC LIMIT 200`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Payout
	for rows.Next() {
		po := Payout{}
		var paidAt sql.NullString
		if err := rows.Scan(&po.ID, &po.ProviderID, &po.AmountCents, &po.Status, &po.PeriodStart, &po.PeriodEnd, &po.Method,
			&po.GatewayRef, &po.CreatedAt, &paidAt, &po.ProviderName, &po.BusinessName); err != nil {
			return nil, err
		}
		setNullable(&po.PaidAt, paidAt)
		out = append(out, po)
	}
	return out, rows.Err()
}

func (s *Store) AuditLog(limit int) ([]AuditEntry, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := s.DB.Query(`SELECT a.id, a.actor_id, a.actor_role, a.action, a.target_type, a.target_id, a.detail, a.ip, a.created_at, COALESCE(u.email,'system')
		FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AuditEntry
	for rows.Next() {
		a := AuditEntry{}
		if err := rows.Scan(&a.ID, &a.ActorID, &a.ActorRole, &a.Action, &a.TargetType, &a.TargetID, &a.Detail, &a.IP, &a.CreatedAt, &a.ActorEmail); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) WalletList() ([]Wallet, error) {
	rows, err := s.DB.Query(`SELECT w.provider_id, w.balance_cents FROM provider_wallets w WHERE w.balance_cents > 0 ORDER BY w.balance_cents DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Wallet
	for rows.Next() {
		var w Wallet
		if err := rows.Scan(&w.ProviderID, &w.BalanceCents); err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, nil
}

// DashboardStats aggregates key metrics.
func (s *Store) DashboardStats() (*DashboardStats, error) {
	d := &DashboardStats{}
	now := time.Now().UTC()
	_ = s.DB.QueryRow(`SELECT COALESCE(SUM(total_cents),0) FROM bookings WHERE status IN ('completed','reviewed','no_show','disputed') AND created_at >= ?`,
		now.AddDate(0, -1, 0).Format(time.RFC3339)).Scan(&d.GMV30d)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM bookings WHERE created_at >= ?`, now.AddDate(0, -1, 0).Format(time.RFC3339)).Scan(&d.Bookings30d)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM provider_profiles WHERE status='approved'`).Scan(&d.ActiveProviders)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM users WHERE role='client' AND status='active'`).Scan(&d.ClientCount)
	_ = s.DB.QueryRow(`SELECT COALESCE(SUM(commission_cents),0) FROM bookings WHERE status IN ('completed','reviewed','no_show') AND created_at >= ?`,
		now.AddDate(0, -1, 0).Format(time.RFC3339)).Scan(&d.Commission30d)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM provider_profiles WHERE status='pending'`).Scan(&d.PendingProviders)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM disputes WHERE status='open'`).Scan(&d.OpenDisputes)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM reports WHERE status='open'`).Scan(&d.OpenReports)
	_ = s.DB.QueryRow(`SELECT COALESCE(SUM(total_cents),0) FROM bookings WHERE status IN ('completed','reviewed','no_show') AND created_at >= ?`,
		now.Format(time.RFC3339)).Scan(&d.GMVToday)
	_ = s.DB.QueryRow(`SELECT COALESCE(SUM(total_cents),0) FROM bookings WHERE status IN ('completed','reviewed','no_show') AND created_at >= ?`,
		now.AddDate(0, 0, -7).Format(time.RFC3339)).Scan(&d.GMVWeek)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM provider_profiles`).Scan(&d.ConversionApps)
	_ = s.DB.QueryRow(`SELECT COUNT(*) FROM provider_profiles WHERE status IN ('approved','suspended')`).Scan(&d.ConversionApproved)
	_ = s.DB.QueryRow(`SELECT COUNT(DISTINCT provider_id) FROM bookings`).Scan(&d.ConversionBooked)
	return d, nil
}

// BookingsByDay returns {day: count} for the last 14 days (chart).
func (s *Store) BookingsByDay(days int) ([]DayCount, error) {
	rows, err := s.DB.Query(`SELECT substr(created_at, 1, 10) AS day, COUNT(*) FROM bookings WHERE created_at >= ? GROUP BY day ORDER BY day`,
		time.Now().UTC().AddDate(0, 0, -days).Format(time.RFC3339))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []DayCount
	for rows.Next() {
		var d DayCount
		if err := rows.Scan(&d.Day, &d.Count); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	// fill gaps
	seen := map[string]bool{}
	for _, d := range out {
		seen[d.Day] = true
	}
	for i := days; i >= 0; i-- {
		day := time.Now().UTC().AddDate(0, 0, -i).Format("2006-01-02")
		if !seen[day] {
			out = append(out, DayCount{Day: day, Count: 0})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Day < out[j].Day })
	return out, nil
}

type DayCount struct {
	Day   string `json:"day"`
	Count int    `json:"count"`
}
