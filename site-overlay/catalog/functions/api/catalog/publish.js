import { getSessionUser, sameOrigin } from "../../_auth.js";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const ALLOWED = {
  "builds": new Set(["zip", "mrpack"]),
  "resource-packs": new Set(["zip", "mcpack"]),
  "shaders": new Set(["zip"]),
  "mods": new Set(["jar", "zip"]),
  "modpacks": new Set(["zip", "mrpack"]),
  "layouts": new Set(["json", "zip"]),
  "skins": new Set(["png"]),
  "customization": new Set(["json", "zip"]),
  "other": new Set(["zip", "json", "png", "jpg", "webp"])
};

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const clean = (value, max) => String(value || "").replace(/[\\\u0000-\u001f]/g, "").trim().slice(0, max);
const id = () => crypto.randomUUID();

async function sha256(file) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, message: "Недопустимый источник запроса." }, 403);
  const user = await getSessionUser(request, env);
  if (!user) return json({ ok: false, message: "Войди в Moon Account, чтобы публиковать материалы." }, 401);
  if (!env.CATALOG_BUCKET) return json({ ok: false, message: "Хранилище каталога ещё не подключено." }, 503);

  let form;
  try { form = await request.formData(); }
  catch { return json({ ok: false, message: "Не удалось прочитать форму загрузки." }, 400); }

  const file = form.get("file");
  const title = clean(form.get("title"), 80);
  const description = clean(form.get("description"), 1200);
  const category = clean(form.get("category"), 32);
  const versions = clean(form.get("minecraft_versions"), 100);
  const source = clean(form.get("source_launcher"), 24).toLowerCase() || "moon";

  if (!(file instanceof File) || !file.size) return json({ ok: false, message: "Выбери файл для публикации." }, 400);
  if (file.size > MAX_UPLOAD_BYTES) return json({ ok: false, message: "Максимальный размер файла — 50 МБ." }, 413);
  if (!title) return json({ ok: false, message: "Укажи название материала." }, 400);
  if (!Object.hasOwn(ALLOWED, category)) return json({ ok: false, message: "Неизвестная категория каталога." }, 400);

  const originalName = clean(file.name, 120);
  const extension = (originalName.match(/\.([a-z0-9]{1,10})$/i) || [])[1]?.toLowerCase() || "";
  if (!ALLOWED[category].has(extension)) {
    return json({ ok: false, message: "Формат файла не подходит для выбранной категории." }, 415);
  }

  const itemId = id();
  const key = `catalog/${itemId}/${crypto.randomUUID()}.${extension}`;
  const digest = await sha256(file);
  const now = new Date().toISOString();
  const contentType = file.type && file.type.length < 120 ? file.type : "application/octet-stream";

  try {
    await env.CATALOG_BUCKET.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType },
      customMetadata: { itemId, ownerId: String(user.id), sha256: digest }
    });
    await env.DB.prepare(
      `INSERT INTO moon_catalog_items
        (id, owner_account_id, title, description, category, minecraft_versions,
         source_launcher, file_name, file_key, file_size, mime_type, sha256,
         status, downloads, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)`
    ).bind(
      itemId, user.id, title, description, category, versions, source,
      originalName, key, file.size, contentType, digest, now
    ).run();
    return json({ ok: true, id: itemId, status: "pending", message: "Материал загружен и отправлен на проверку." }, 201);
  } catch {
    await env.CATALOG_BUCKET.delete(key).catch(() => {});
    return json({ ok: false, message: "Не удалось сохранить материал. Попробуй ещё раз." }, 500);
  }
}
