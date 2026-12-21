import { json, readJson, requireAdmin, text, validHttpsUrl } from "../../_utils.js";

export async function onRequestPost({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  if (!env.DB) return json({ error: "database_not_configured", message: "База D1 не подключена." }, 503);
  try {
    const body = await readJson(request);
    const version = text(body.version, 40, true);
    const fileUrl = text(body.file_url, 1000, true);
    const sha256 = text(body.sha256, 64);
    if (!version || !fileUrl) return json({ error: "validation_error", message: "Укажи версию и ссылку на APK." }, 400);
    if (!validHttpsUrl(fileUrl)) return json({ error: "invalid_url", message: "Ссылка на APK должна начинаться с HTTPS." }, 400);
    if (sha256 && !/^[a-f0-9]{64}$/i.test(sha256)) return json({ error: "invalid_sha256", message: "SHA-256 должен содержать 64 шестнадцатеричных символа." }, 400);
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO releases (version, platform, notes, file_url, file_size, sha256, min_android, published_at, is_published) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)"
    ).bind(version, text(body.platform, 30) || "Android", text(body.notes, 2000), fileUrl, text(body.file_size, 30), sha256.toLowerCase(), text(body.min_android, 30), now).run();
    return json({ ok: true, version }, 201);
  } catch (error) {
    const message = error.message === "invalid_json" ? "Некорректный JSON." : error.message === "request_too_large" ? "Слишком большой запрос." : "Не удалось сохранить релиз.";
    return json({ error: "release_create_failed", message }, 400);
  }
}
