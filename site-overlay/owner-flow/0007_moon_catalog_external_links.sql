ALTER TABLE moon_catalog_v2_items
  ADD COLUMN external_url TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_moon_catalog_external_url
  ON moon_catalog_v2_items(external_url);
