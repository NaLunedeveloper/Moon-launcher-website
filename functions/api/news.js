import { json, unavailable } from "../_utils.js";

export async function onRequestGet({ env }) {
  if (!env.DB) return unavailable("База данных Layero ещё не подключена.");
  try {
    const { results = [] } = await env.DB.prepare(
      "SELECT slug, title, summary, body, published_at FROM news WHERE is_published = 1 ORDER BY published_at DESC LIMIT 30"
    ).all();
    return json({ items: results });
  } catch {
    return json({ error: "news_load_failed", message: "Не удалось загрузить новости." }, 500);
  }
}
