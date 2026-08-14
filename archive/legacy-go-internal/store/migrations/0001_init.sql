-- GlowGo schema v1. All money INTEGER cents. All timestamps TEXT RFC3339 UTC (Go-generated).

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone         TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('client','provider','admin')),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  age_confirmed INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  ip         TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE client_profiles (
  user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  skin_tone       TEXT NOT NULL DEFAULT '2',
  glow_level      TEXT NOT NULL DEFAULT 'natural',
  sensitivities   TEXT NOT NULL DEFAULT '',
  default_address TEXT NOT NULL DEFAULT '',
  default_lat     REAL,
  default_lng     REAL,
  credit_cents    INTEGER NOT NULL DEFAULT 0,
  referral_code   TEXT UNIQUE,
  referred_by     TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE provider_profiles (
  user_id           INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  business_name     TEXT NOT NULL DEFAULT '',
  tagline           TEXT NOT NULL DEFAULT '',
  bio               TEXT NOT NULL DEFAULT '',
  photo_url         TEXT NOT NULL DEFAULT '',
  portfolio         TEXT NOT NULL DEFAULT '[]',
  license_type      TEXT NOT NULL DEFAULT '',
  license_number    TEXT NOT NULL DEFAULT '',
  license_state     TEXT NOT NULL DEFAULT '',
  insurance_carrier TEXT NOT NULL DEFAULT '',
  insurance_policy  TEXT NOT NULL DEFAULT '',
  insurance_expiry  TEXT NOT NULL DEFAULT '',
  sanitation_cert   TEXT NOT NULL DEFAULT '',
  sanitation_date   TEXT NOT NULL DEFAULT '',
  verified_at       TEXT,
  verification_note TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
  rejection_reason  TEXT NOT NULL DEFAULT '',
  radius_km         REAL NOT NULL DEFAULT 25,
  per_km_rate_cents INTEGER NOT NULL DEFAULT 250,
  base_lat          REAL NOT NULL DEFAULT 0,
  base_lng          REAL NOT NULL DEFAULT 0,
  base_address      TEXT NOT NULL DEFAULT '',
  buffer_minutes    INTEGER NOT NULL DEFAULT 30,
  travel_speed_kmh  REAL NOT NULL DEFAULT 30,
  payout_bank       TEXT NOT NULL DEFAULT '',
  avg_rating        REAL NOT NULL DEFAULT 0,
  rating_count      INTEGER NOT NULL DEFAULT 0,
  booking_count     INTEGER NOT NULL DEFAULT 0,
  strikes           INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE TABLE services (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id      INTEGER NOT NULL REFERENCES provider_profiles(user_id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER NOT NULL,
  price_cents      INTEGER NOT NULL,
  active           INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL
);
CREATE INDEX idx_services_provider ON services(provider_id);

CREATE TABLE addons (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id      INTEGER NOT NULL REFERENCES provider_profiles(user_id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  price_cents      INTEGER NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 0,
  active           INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL
);

CREATE TABLE availability_rules (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id  INTEGER NOT NULL REFERENCES provider_profiles(user_id) ON DELETE CASCADE,
  dow          INTEGER NOT NULL CHECK (dow BETWEEN 0 AND 6),
  start_minute INTEGER NOT NULL,
  end_minute   INTEGER NOT NULL,
  active       INTEGER NOT NULL DEFAULT 1,
  UNIQUE (provider_id, dow)
);

CREATE TABLE avail_overrides (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id  INTEGER NOT NULL REFERENCES provider_profiles(user_id) ON DELETE CASCADE,
  date         TEXT NOT NULL, -- YYYY-MM-DD
  kind         TEXT NOT NULL CHECK (kind IN ('open','blocked')),
  start_minute INTEGER,
  end_minute   INTEGER,
  UNIQUE (provider_id, date)
);

CREATE TABLE bookings (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  ref                  TEXT NOT NULL UNIQUE,
  idem_key             TEXT NOT NULL UNIQUE,
  client_id            INTEGER NOT NULL REFERENCES users(id),
  provider_id          INTEGER NOT NULL REFERENCES users(id),
  service_id           INTEGER NOT NULL REFERENCES services(id),
  addon_ids            TEXT NOT NULL DEFAULT '[]',
  status               TEXT NOT NULL DEFAULT 'requested' CHECK (status IN
    ('requested','confirmed','in_progress','completed','reviewed','cancelled','no_show','disputed','refunded')),
  scheduled_start      TEXT NOT NULL,
  scheduled_end        TEXT NOT NULL,
  duration_minutes     INTEGER NOT NULL,
  address              TEXT NOT NULL,
  lat                  REAL NOT NULL,
  lng                  REAL NOT NULL,
  notes                TEXT NOT NULL DEFAULT '',
  client_tz            TEXT NOT NULL DEFAULT 'UTC',
  distance_km          REAL NOT NULL DEFAULT 0,
  travel_fee_cents     INTEGER NOT NULL DEFAULT 0,
  service_price_cents  INTEGER NOT NULL,
  addons_price_cents   INTEGER NOT NULL DEFAULT 0,
  subtotal_cents       INTEGER NOT NULL,
  total_cents          INTEGER NOT NULL,
  deposit_cents        INTEGER NOT NULL,
  balance_cents        INTEGER NOT NULL,
  commission_cents     INTEGER NOT NULL,
  processing_cents     INTEGER NOT NULL DEFAULT 0,
  provider_share_cents INTEGER NOT NULL DEFAULT 0,
  tip_cents            INTEGER NOT NULL DEFAULT 0,
  credit_applied_cents INTEGER NOT NULL DEFAULT 0,
  cancel_reason        TEXT NOT NULL DEFAULT '',
  cancelled_by         TEXT NOT NULL DEFAULT '',
  cancelled_at         TEXT,
  expires_at           TEXT,
  started_at           TEXT,
  completed_at         TEXT,
  reviewed_at          TEXT,
  balance_paid         INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
CREATE INDEX idx_bookings_client ON bookings(client_id, status);
CREATE INDEX idx_bookings_provider ON bookings(provider_id, scheduled_start);
CREATE INDEX idx_bookings_window ON bookings(provider_id, status, scheduled_start, scheduled_end);

CREATE TABLE payments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  kind       TEXT NOT NULL CHECK (kind IN ('deposit','balance','tip','refund')),
  amount_cents INTEGER NOT NULL, -- signed: negative = money back to client
  status     TEXT NOT NULL CHECK (status IN ('pending','succeeded','failed','refunded')),
  gateway    TEXT NOT NULL,
  gateway_ref TEXT NOT NULL DEFAULT '',
  idem_key   TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_payments_booking ON payments(booking_id);

CREATE TABLE ledger_entries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES users(id),
  booking_id  INTEGER REFERENCES bookings(id),
  kind        TEXT NOT NULL,
  amount_cents INTEGER NOT NULL, -- signed
  memo        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_ledger_user ON ledger_entries(user_id);
CREATE INDEX idx_ledger_booking ON ledger_entries(booking_id);

CREATE TABLE provider_wallets (
  provider_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance_cents INTEGER NOT NULL DEFAULT 0,
  updated_at   TEXT NOT NULL
);

CREATE TABLE payouts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id  INTEGER NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('pending','paid','failed')),
  period_start TEXT NOT NULL,
  period_end   TEXT NOT NULL,
  method       TEXT NOT NULL DEFAULT 'simulated',
  gateway_ref  TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  paid_at      TEXT
);
CREATE INDEX idx_payouts_provider ON payouts(provider_id, created_at);

CREATE TABLE reviews (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id),
  client_id  INTEGER NOT NULL REFERENCES users(id),
  provider_id INTEGER NOT NULL REFERENCES users(id),
  rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title      TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL DEFAULT '',
  tags       TEXT NOT NULL DEFAULT '[]',
  photo_url  TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden')),
  flagged    INTEGER NOT NULL DEFAULT 0,
  reply      TEXT NOT NULL DEFAULT '',
  reply_at   TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_reviews_provider ON reviews(provider_id, status);

CREATE TABLE messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  sender_id  INTEGER NOT NULL REFERENCES users(id),
  kind       TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','system')),
  body       TEXT NOT NULL,
  read_at    TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_messages_booking ON messages(booking_id, id);

CREATE TABLE notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  link       TEXT NOT NULL DEFAULT '',
  read_at    TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, read_at);

CREATE TABLE reports (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id  INTEGER NOT NULL REFERENCES users(id),
  booking_id   INTEGER REFERENCES bookings(id),
  provider_id  INTEGER REFERENCES users(id),
  target_type  TEXT NOT NULL,
  target_id    INTEGER NOT NULL,
  reason       TEXT NOT NULL,
  details      TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  resolution   TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  resolved_at  TEXT
);
CREATE INDEX idx_reports_status ON reports(status, created_at);

CREATE TABLE disputes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id   INTEGER NOT NULL UNIQUE REFERENCES bookings(id),
  opened_by    INTEGER NOT NULL REFERENCES users(id),
  reason       TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolution   TEXT NOT NULL DEFAULT '',
  refund_cents INTEGER NOT NULL DEFAULT 0,
  notes        TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  resolved_at  TEXT
);

CREATE TABLE favorites (
  client_id   INTEGER NOT NULL REFERENCES users(id),
  provider_id INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL,
  PRIMARY KEY (client_id, provider_id)
);

CREATE TABLE referrals (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  code             TEXT NOT NULL,
  referrer_id      INTEGER NOT NULL REFERENCES users(id),
  referred_user_id INTEGER NOT NULL REFERENCES users(id),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','rewarded')),
  created_at       TEXT NOT NULL,
  rewarded_at      TEXT
);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id    INTEGER NOT NULL DEFAULT 0,
  actor_role  TEXT NOT NULL DEFAULT '',
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id   INTEGER NOT NULL DEFAULT 0,
  detail      TEXT NOT NULL DEFAULT '',
  ip          TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_audit_created ON audit_log(created_at DESC);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER NOT NULL DEFAULT 0
);

-- Defaults (admin-tunable)
INSERT INTO settings (key, value, updated_at, updated_by) VALUES
 ('commission_bp','2000', datetime('now'), 0),      -- 20% of service+addons
 ('deposit_bp','3000', datetime('now'), 0),         -- 30% deposit of service+addons
 ('accept_window_minutes','60', datetime('now'), 0),
 ('lead_hours','2', datetime('now'), 0),
 ('client_cancel_full_hours','24', datetime('now'), 0),
 ('no_show_grace_minutes','30', datetime('now'), 0),
 ('provider_cancel_credit_cents','1500', datetime('now'), 0),
 ('referral_credit_cents','1000', datetime('now'), 0),
 ('glowpoints_per_dollar','1', datetime('now'), 0),
 ('glowpoints_redeem_cents','500', datetime('now'), 0),
 ('glowpoints_threshold','100', datetime('now'), 0),
 ('search_radius_km','25', datetime('now'), 0),
 ('max_search_radius_km','80', datetime('now'), 0),
 ('booking_rate_hour','10', datetime('now'), 0);
