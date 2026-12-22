import assert from "node:assert/strict";
import { replaceSqliteSyntax } from "../server/db.js";

const accountLookup = replaceSqliteSyntax(
  "SELECT id FROM accounts WHERE username = ? COLLATE NOCASE LIMIT 1"
);
assert.equal(
  accountLookup,
  "SELECT id FROM accounts WHERE LOWER(username) = LOWER($1) LIMIT 1"
);

const ignoreInsert = replaceSqliteSyntax(
  "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)"
);
assert.equal(
  ignoreInsert,
  "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT DO NOTHING"
);

const replaceJoin = replaceSqliteSyntax(
  "INSERT OR REPLACE INTO yggdrasil_joins (account_id, profile_uuid, server_id, ip_address, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
);
assert.match(replaceJoin, /ON CONFLICT \(profile_uuid, server_id\) DO UPDATE SET/);
assert.match(replaceJoin, /expires_at = EXCLUDED\.expires_at/);
assert.match(replaceJoin, /VALUES \(\$1, \$2, \$3, \$4, \$5, \$6\)/);

console.log("Layero PostgreSQL adapter compatibility tests passed.");
