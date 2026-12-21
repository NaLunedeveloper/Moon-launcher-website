CREATE TABLE IF NOT EXISTS moon_catalog_items (
  id TEXT PRIMARY KEY,
  owner_account_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  minecraft_versions TEXT NOT NULL DEFAULT '',
  source_launcher TEXT NOT NULL DEFAULT 'moon',
  file_name TEXT NOT NULL,
  file_key TEXT NOT NULL UNIQUE,
  file_size INTEGER NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  sha256 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'rejected')),
  downloads INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT,
  review_note TEXT
);

CREATE INDEX IF NOT EXISTS moon_catalog_public_idx
  ON moon_catalog_items(status, category, created_at DESC);

CREATE INDEX IF NOT EXISTS moon_catalog_owner_idx
  ON moon_catalog_items(owner_account_id, created_at DESC);
