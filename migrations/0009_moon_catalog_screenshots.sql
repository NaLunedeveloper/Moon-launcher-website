ALTER TABLE moon_catalog_v2_items
  ADD COLUMN screenshot_key TEXT NOT NULL DEFAULT '';

ALTER TABLE moon_catalog_v2_items
  ADD COLUMN screenshot_size INTEGER NOT NULL DEFAULT 0;
