-- Additional official Moon Account staff roles.
-- The legacy accounts.role CHECK constraint remains unchanged for backward compatibility.
CREATE TABLE IF NOT EXISTS moon_account_staff_roles (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('moderator', 'developer')),
  assigned_by INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  assigned_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_moon_account_staff_roles_role
  ON moon_account_staff_roles(role, assigned_at DESC);
