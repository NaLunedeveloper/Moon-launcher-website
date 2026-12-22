import pg from "pg";

const { Pool } = pg;
const INSERT_ID_TABLES = new Set([
  "accounts", "news", "catalog_items", "releases", "minecraft_versions",
  "audit_log", "announcements", "yggdrasil_login_failures", "moon_catalog_v2_reports"
]);

function replaceSqliteSyntax(sql) {
  let value = String(sql).trim().replace(/;\s*$/, "");

  const joinReplace = value.match(/^INSERT\s+OR\s+REPLACE\s+INTO\s+yggdrasil_joins\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)$/i);
  if (joinReplace) {
    value = `INSERT INTO yggdrasil_joins (${joinReplace[1]}) VALUES (${joinReplace[2]})
      ON CONFLICT (profile_uuid, server_id) DO UPDATE SET
        account_id = EXCLUDED.account_id,
        ip_address = EXCLUDED.ip_address,
        created_at = EXCLUDED.created_at,
        expires_at = EXCLUDED.expires_at`;
  }

  const ignoreInsert = /^INSERT\s+OR\s+IGNORE\s+INTO\s+/i.test(value);
  if (ignoreInsert) value = value.replace(/^INSERT\s+OR\s+IGNORE\s+INTO\s+/i, "INSERT INTO ");

  value = value.replace(
    /([a-zA-Z_][a-zA-Z0-9_.]*)\s*=\s*\?\s+COLLATE\s+NOCASE/gi,
    "LOWER($1) = LOWER(?)"
  );

  let output = "";
  let parameter = 0;
  let quote = null;
  let lineComment = false;
  let blockComment = false;

  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    const next = value[i + 1];

    if (lineComment) {
      output += char;
      if (char === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      output += char;
      if (char === "*" && next === "/") {
        output += next;
        i += 1;
        blockComment = false;
      }
      continue;
    }
    if (quote) {
      output += char;
      if (char === quote) {
        if (next === quote) {
          output += next;
          i += 1;
        } else {
          quote = null;
        }
      } else if (char === "\\" && next) {
        output += next;
        i += 1;
      }
      continue;
    }

    if (char === "-" && next === "-") {
      output += char + next;
      i += 1;
      lineComment = true;
    } else if (char === "/" && next === "*") {
      output += char + next;
      i += 1;
      blockComment = true;
    } else if (char === "'" || char === '"') {
      quote = char;
      output += char;
    } else if (char === "?") {
      parameter += 1;
      output += `$${parameter}`;
    } else {
      output += char;
    }
  }

  if (ignoreInsert && !/\bON\s+CONFLICT\b/i.test(output)) {
    output += " ON CONFLICT DO NOTHING";
  }
  return output;
}

class PgStatement {
  constructor(pool, sql) {
    this.pool = pool;
    this.sql = sql;
    this.values = [];
  }

  bind(...values) {
    this.values = values;
    return this;
  }

  async first(column) {
    const result = await this.pool.query(replaceSqliteSyntax(this.sql), this.values);
    const row = result.rows[0] ?? null;
    return column && row ? (row[column] ?? null) : row;
  }

  async all() {
    const result = await this.pool.query(replaceSqliteSyntax(this.sql), this.values);
    return { results: result.rows, success: true, meta: { changes: result.rowCount ?? 0 } };
  }

  async run() {
    let sql = replaceSqliteSyntax(this.sql);
    if (/^INSERT\s+INTO\s+accounts\b/i.test(sql) && !/\bRETURNING\b/i.test(sql)) {
      sql += " RETURNING id";
    }
    try {
      const result = await this.pool.query(sql, this.values);
      return {
        success: true,
        meta: {
          changes: result.rowCount ?? 0,
          last_row_id: result.rows?.[0]?.id ?? null
        }
      };
    } catch (error) {
      if (error?.code === "23505") {
        const compatible = new Error(`UNIQUE constraint failed: ${error.constraint || "record"}`);
        compatible.code = error.code;
        compatible.cause = error;
        throw compatible;
      }
      throw error;
    }
  }
}

export class PostgresD1Adapter {
  constructor(pool) {
    this.pool = pool;
  }

  prepare(sql) {
    return new PgStatement(this.pool, sql);
  }

  async close() {
    await this.pool.end();
  }
}

export async function connectLayeroDatabase(connectionString) {
  if (!connectionString) return { db: null, pool: null, error: null };

  const pool = new Pool({
    connectionString,
    max: 8,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 8000,
    application_name: "moon-launcher-layero"
  });

  try {
    const client = await pool.connect();
    try {
      await client.query("SELECT 1");
      const fs = await import("node:fs/promises");
      const { fileURLToPath } = await import("node:url");
      const schemaPath = fileURLToPath(new URL("./schema.sql", import.meta.url));
      const schema = await fs.readFile(schemaPath, "utf8");
      await client.query(schema);
    } finally {
      client.release();
    }
    return { db: new PostgresD1Adapter(pool), pool, error: null };
  } catch (error) {
    await pool.end().catch(() => {});
    return { db: null, pool: null, error };
  }
}
