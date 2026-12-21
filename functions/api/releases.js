import { json, unavailable } from "../_utils.js";

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ latest: null, items: [], configured: false });
  try {
    const { results = [] } = await env.DB.prepare(
      "SELECT version, platform, notes, file_url, file_size, sha256, min_android, published_at FROM releases WHERE is_published = 1 ORDER BY published_at DESC LIMIT 20"
    ).all();
    return json({ latest: results[0] || null, items: results, configured: true });
  } catch {
    return json({ error: "releases_load_failed", message: "Не удалось загрузить список релизов." }, 500);
  }
}
