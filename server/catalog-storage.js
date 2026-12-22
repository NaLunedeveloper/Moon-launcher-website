import { createHash } from "node:crypto";
import { Readable } from "node:stream";

/**
 * Layero's Node runtime has a persistent PostgreSQL connection but no R2 binding.
 * Keep catalog objects in PostgreSQL BYTEA so app uploads and downloads survive
 * restarts and redeploys. The API enforces a shared catalog quota and per-file
 * limits before calling this adapter.
 */
export function createPostgresCatalogStorage(db) {
  if (!db) return undefined;

  return {
    async put(key, value, options = {}) {
      const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
      const metadata = options.httpMetadata || {};
      const contentType = String(metadata.contentType || "application/octet-stream").slice(0, 120);
      const contentDisposition = String(metadata.contentDisposition || "").slice(0, 512);
      const customMetadata = JSON.stringify(options.customMetadata || {});
      const etag = createHash("sha256").update(bytes).digest("hex");
      await db.prepare(
        "INSERT INTO moon_catalog_file_objects " +
        "(object_key, file_data, file_size, content_type, content_disposition, custom_metadata, etag, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        key, bytes, bytes.length, contentType, contentDisposition,
        customMetadata, etag, new Date().toISOString()
      ).run();
      return { key, size: bytes.length, etag };
    },

    async get(key) {
      const row = await db.prepare(
        "SELECT file_data, file_size, content_type, content_disposition, etag " +
        "FROM moon_catalog_file_objects WHERE object_key = ? LIMIT 1"
      ).bind(key).first();
      if (!row) return null;
      const bytes = Buffer.isBuffer(row.file_data) ? row.file_data : Buffer.from(row.file_data);
      return {
        body: Readable.toWeb(Readable.from([bytes])),
        size: Number(row.file_size || bytes.length),
        httpMetadata: {
          contentType: row.content_type || "application/octet-stream",
          contentDisposition: row.content_disposition || ""
        },
        httpEtag: row.etag || ""
      };
    },

    async delete(key) {
      await db.prepare("DELETE FROM moon_catalog_file_objects WHERE object_key = ?").bind(key).run();
    }
  };
}
