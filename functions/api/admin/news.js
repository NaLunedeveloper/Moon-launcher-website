import { json, readJson, requireAdmin, slugify, text } from "../../_utils.js";

export async function onRequestPost({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  if (!env.DB) return json({ error: "database_not_configured", message: "База D1 не подключена." }, 503);
  try {
    const body = await readJson(request);
    const title = text(body.title, 140, true);
    const summary = text(body.summary, 320, true);
    const content = text(body.body, 12000);
    if (!title || !summary) return json({ error: "validation_error", message: "Укажи заголовок и краткое описание." }, 400);
    const slug = slugify(`${title}-${crypto.randomUUID().slice(0, 6)}`);
    const now = new Date().toISOString();
    const result = await env.DB.prepare(
      "INSERT INTO news (slug, title, summary, body, published_at, is_published) VALUES (?, ?, ?, ?, ?, 1)"
    ).bind(slug, title, summary, content || "", now).run();
    return json({ ok: true, id: result.meta?.last_row_id, slug }, 201);
  } catch (error) {
    const message = error.message === "invalid_json" ? "Некорректный JSON." : error.message === "request_too_large" ? "Слишком большой запрос." : "Не удалось сохранить новость.";
    return json({ error: "news_create_failed", message }, 400);
  }
}
