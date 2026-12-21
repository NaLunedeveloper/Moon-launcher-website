CREATE TABLE IF NOT EXISTS moon_skins (
  profile_uuid TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  png_base64 TEXT NOT NULL CHECK (length(png_base64) <= 180000),
  png_sha256 TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT 'default' CHECK (model IN ('default', 'slim')),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_moon_skins_hash
  ON moon_skins(png_sha256);

CREATE INDEX IF NOT EXISTS idx_moon_skins_account
  ON moon_skins(account_id);
