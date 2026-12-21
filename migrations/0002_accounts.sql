PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(username) BETWEEN 3 AND 16),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'admin', 'owner')),
  minecraft_username TEXT NOT NULL DEFAULT '',
  minecraft_uuid TEXT NOT NULL DEFAULT '',
  is_banned INTEGER NOT NULL DEFAULT 0 CHECK(is_banned IN (0, 1)),
  ban_reason TEXT NOT NULL DEFAULT '',
  banned_at TEXT,
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL,
  last_login_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_accounts_role_created ON accounts(role, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_accounts_banned ON accounts(is_banned, username);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_account_expiry ON sessions(account_id, expires_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC);

CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message TEXT NOT NULL CHECK(length(message) <= 500),
  created_by INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_announcements_active ON announcements(is_active, created_at DESC);

-- There is exactly one creator account; the username and invite bootstrap are checked in the API.
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_single_owner ON accounts(role) WHERE role = 'owner';
-- A verified Minecraft profile can belong to only one Moon Account.
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_unique_minecraft_uuid ON accounts(minecraft_uuid) WHERE minecraft_uuid <> '';
