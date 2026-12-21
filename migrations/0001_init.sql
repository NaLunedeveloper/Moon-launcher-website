PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL CHECK(length(title) <= 140),
  summary TEXT NOT NULL DEFAULT '' CHECK(length(summary) <= 320),
  body TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL,
  is_published INTEGER NOT NULL DEFAULT 0 CHECK(is_published IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_news_published_date ON news(is_published, published_at DESC);

CREATE TABLE IF NOT EXISTS catalog_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL CHECK(length(title) <= 120),
  kind TEXT NOT NULL CHECK(kind IN ('mod', 'resource_pack', 'shader', 'tool')),
  minecraft_version TEXT NOT NULL DEFAULT '',
  loader TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  download_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  is_published INTEGER NOT NULL DEFAULT 0 CHECK(is_published IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_catalog_published ON catalog_items(is_published, kind, created_at DESC);

CREATE TABLE IF NOT EXISTS releases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'Android',
  notes TEXT NOT NULL DEFAULT '',
  file_url TEXT NOT NULL,
  file_size TEXT NOT NULL DEFAULT '',
  sha256 TEXT NOT NULL DEFAULT '',
  min_android TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL,
  is_published INTEGER NOT NULL DEFAULT 0 CHECK(is_published IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_releases_published ON releases(is_published, published_at DESC);

CREATE TABLE IF NOT EXISTS minecraft_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  minecraft_version TEXT NOT NULL,
  loader TEXT NOT NULL DEFAULT 'Vanilla',
  status TEXT NOT NULL DEFAULT 'available',
  notes TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_published INTEGER NOT NULL DEFAULT 0 CHECK(is_published IN (0, 1)),
  UNIQUE(minecraft_version, loader)
);
CREATE INDEX IF NOT EXISTS idx_versions_published ON minecraft_versions(is_published, sort_order DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
