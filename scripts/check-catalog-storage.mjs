import assert from "node:assert/strict";
import { createPostgresCatalogStorage } from "../server/catalog-storage.js";

const rows = new Map();
const fakeDb = {
  prepare(sql) {
    return {
      bind(...values) {
        if (sql.startsWith("INSERT INTO moon_catalog_file_objects")) {
          return { run: async () => {
            rows.set(values[0], {
              file_data: values[1],
              file_size: values[2],
              content_type: values[3],
              content_disposition: values[4],
              etag: values[6]
            });
            return { success: true };
          } };
        }
        if (sql.startsWith("SELECT file_data")) {
          return { first: async () => rows.get(values[0]) || null };
        }
        if (sql.startsWith("DELETE FROM moon_catalog_file_objects")) {
          return { run: async () => {
            rows.delete(values[0]);
            return { success: true };
          } };
        }
        throw new Error("Unexpected catalog storage SQL: " + sql);
      }
    };
  }
};

const storage = createPostgresCatalogStorage(fakeDb);
const original = Buffer.from([0, 1, 2, 3, 250, 251, 252, 253]);
await storage.put("catalog/test/file.zip", original, {
  httpMetadata: {
    contentType: "application/zip",
    contentDisposition: 'attachment; filename="file.zip"'
  },
  customMetadata: { uploader: "test" }
});
const stored = await storage.get("catalog/test/file.zip");
assert.ok(stored);
assert.equal(stored.size, original.length);
assert.equal(stored.httpMetadata.contentType, "application/zip");
assert.deepEqual(Buffer.from(await new Response(stored.body).arrayBuffer()), original);
await storage.delete("catalog/test/file.zip");
assert.equal(await storage.get("catalog/test/file.zip"), null);
assert.equal(createPostgresCatalogStorage(null), undefined);

console.log("Persistent PostgreSQL-backed Moon Catalog storage tests passed.");
