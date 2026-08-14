-- v4: completion-code flow columns (dropped from 0003 in an edit; new migration so
-- environments that already applied 0003 converge).
ALTER TABLE bookings ADD COLUMN confirm_code TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN balance_pending INTEGER NOT NULL DEFAULT 0;
