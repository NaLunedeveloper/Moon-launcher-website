CREATE INDEX IF NOT EXISTS idx_moon_catalog_v2_public_created
  ON moon_catalog_v2_items(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_moon_catalog_v2_public_type_created
  ON moon_catalog_v2_items(status, item_type, created_at DESC);
