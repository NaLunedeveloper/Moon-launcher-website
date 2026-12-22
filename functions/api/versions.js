import { json, unavailable } from "../_utils.js";

export async function onRequestGet({ env }) {
  if (!env.DB) return unavailable("База данных Layero ещё не подключена.");
  try {
    const { results = [] } = await env.DB.prepare(
      "SELECT minecraft_version, loader, status, notes, updated_at FROM minecraft_versions WHERE is_published = 1 ORDER BY sort_order DESC, minecraft_version DESC LIMIT 100"
    ).all();
    return json({ items: results });
  } catch {
    return json({ error: "versions_load_failed", message: "Не удалось загрузить список версий." }, 500);
  }
}
