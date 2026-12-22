import { json, readJson, requireAdmin, slugify, text, validHttpsUrl } from "../../_utils.js";

const ALLOWED = ["mod", "resource_pack", "shader", "tool"];
export async function onRequestPost({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  if (!env.DB) return json({ error: "database_not_configured", message: "База данных Layero не подключена." }, 503);
  try {
    const body = await readJson(request);
    const title = text(body.title, 120, true);
    const description = text(body.description, 600, true);
    const kind = text(body.kind, 30, true);
    const downloadUrl = text(body.download_url, 1000);
    if (!title || !description || !ALLOWED.includes(kind)) return json({ error: "validation_error", message: "Проверь название, описание и тип материала." }, 400);
    if (!validHttpsUrl(downloadUrl, true)) return json({ error: "invalid_url", message: "Ссылка на скачивание должна начинаться с HTTPS." }, 400);
    const slug = slugify(`${title}-${crypto.randomUUID().slice(0, 6)}`);
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO catalog_items (slug, title, kind, minecraft_version, loader, description, download_url, created_at, is_published) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)"
    ).bind(slug, title, kind, text(body.minecraft_version, 40), text(body.loader, 60), description, downloadUrl, now).run();
    return json({ ok: true, slug }, 201);
  } catch (error) {
    const message = error.message === "invalid_json" ? "Некорректный JSON." : error.message === "request_too_large" ? "Слишком большой запрос." : "Не удалось сохранить материал.";
    return json({ error: "catalog_create_failed", message }, 400);
  }
}
