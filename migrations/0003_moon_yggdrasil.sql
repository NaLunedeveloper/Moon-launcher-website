ALTER TABLE accounts ADD COLUMN moon_profile_uuid TEXT;
ALTER TABLE accounts ADD COLUMN moon_profile_name TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_moon_profile_uuid
  ON accounts(moon_profile_uuid);

CREATE TABLE IF NOT EXISTS yggdrasil_tokens (
  token_hash TEXT PRIMARY KEY,
  client_token TEXT NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  profile_uuid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_yggdrasil_tokens_account
  ON yggdrasil_tokens(account_id);

CREATE INDEX IF NOT EXISTS idx_yggdrasil_tokens_expiry
  ON yggdrasil_tokens(expires_at);

CREATE TABLE IF NOT EXISTS yggdrasil_joins (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  profile_uuid TEXT NOT NULL,
  server_id TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (profile_uuid, server_id)
);

CREATE INDEX IF NOT EXISTS idx_yggdrasil_joins_expiry
  ON yggdrasil_joins(expires_at);

CREATE TABLE IF NOT EXISTS yggdrasil_login_failures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_yggdrasil_login_failures_ip_time
  ON yggdrasil_login_failures(ip_hash, created_at);
