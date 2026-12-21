import { json, readJson, requireAdmin, text } from "../../_utils.js";

const ALLOWED_STATUS = ["available", "testing", "disabled"];
export async function onRequestPost({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  if (!env.DB) return json({ error: "database_not_configured", message: "База D1 не подключена." }, 503);
  try {
    const body = await readJson(request);
    const version = text(body.minecraft_version, 40, true);
    const loader = text(body.loader, 60, true);
    const status = text(body.status, 20) || "available";
    if (!version || !loader || !ALLOWED_STATUS.includes(status)) {
      return json({ error: "validation_error", message: "Укажи версию, загрузчик и корректный статус." }, 400);
    }
    const now = new Date().toISOString();
    const result = await env.DB.prepare(
      "INSERT INTO minecraft_versions (minecraft_version, loader, status, notes, sort_order, updated_at, is_published) VALUES (?, ?, ?, ?, ?, ?, 1) ON CONFLICT(minecraft_version, loader) DO UPDATE SET status = excluded.status, notes = excluded.notes, sort_order = excluded.sort_order, updated_at = excluded.updated_at, is_published = 1"
    ).bind(version, loader, status, text(body.notes, 500), Number.parseInt(version.replace(/[^0-9]/g, ""), 10) || 0, now).run();
    return json({ ok: true, minecraft_version: version, loader, updated: Boolean(result.meta?.changes) }, 201);
  } catch (error) {
    const message = error.message === "invalid_json" ? "Некорректный JSON." : error.message === "request_too_large" ? "Слишком большой запрос." : "Не удалось сохранить версию Minecraft.";
    return json({ error: "version_create_failed", message }, 400);
  }
}
