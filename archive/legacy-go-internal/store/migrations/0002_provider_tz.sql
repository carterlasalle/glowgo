-- v2: provider timezone + free travel radius.
ALTER TABLE provider_profiles ADD COLUMN provider_tz TEXT NOT NULL DEFAULT 'America/New_York';
ALTER TABLE provider_profiles ADD COLUMN free_radius_km REAL NOT NULL DEFAULT 5;
