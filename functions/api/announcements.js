import { json } from "../_utils.js";

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ items: [] });
  try {
    const result = await env.DB.prepare(
      "SELECT id, message, created_at FROM announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 5"
    ).all();
    return json({ items: result.results || [] });
  } catch {
    return json({ items: [] });
  }
}
