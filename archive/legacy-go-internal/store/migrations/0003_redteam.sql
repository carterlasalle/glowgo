-- v3: red-team folded fixes.
ALTER TABLE provider_wallets ADD COLUMN held_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE client_profiles ADD COLUMN cancel_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE services ADD COLUMN prep_guide TEXT NOT NULL DEFAULT '';
ALTER TABLE audit_log ADD COLUMN prev_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE provider_profiles ADD COLUMN decline_count INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS uq_booking_start ON bookings(provider_id, scheduled_start) WHERE status IN ('requested','confirmed','in_progress');
