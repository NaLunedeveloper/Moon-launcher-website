import { getSessionUser, sameOrigin } from "../../_auth.js";

const TYPES = new Set(["build", "resourcepack", "shaderpack", "mod", "modpack", "layout", "skin", "customization", "other"]);
const TYPE_ALIASES = new Map([
  ["builds", "build"],
  ["resource-packs", "resourcepack"],
  ["shaders", "shaderpack"],
  ["mods", "mod"],
  ["modpacks", "modpack"],
  ["layouts", "layout"],
  ["skins", "skin"]
]);
const PUBLIC_CATEGORIES = {
  build: "builds", resourcepack: "resource-packs", shaderpack: "shaders",
  mod: "mods", modpack: "modpacks", layout: "layouts", skin: "skins",
  customization: "customization", other: "other"
};
const MAX_FILE_BYTES = 40 * 1024 * 1024;
const MAX_SCREENSHOT_BYTES = 4 * 1024 * 1024;
const MAX_CATALOG_STORAGE_BYTES = 300 * 1024 * 1024;
const MAX_JSON_BYTES = 1024 * 1024;
const SAFE_EXTENSIONS = {
  build: new Set(["zip", "mrpack"]),
  resourcepack: new Set(["zip", "mcpack"]),
  shaderpack: new Set(["zip"]),
  mod: new Set(["jar", "zip"]),
  modpack: new Set(["zip", "mrpack"]),
  layout: new Set(["json", "zip"]),
  skin: new Set(["png"]),
  customization: new Set(["json", "zip"]),
  other: new Set(["zip", "json", "png", "jpg", "webp"])
};
const MIME = {
  zip: "application/zip", mrpack: "application/octet-stream", mcpack: "application/zip",
  jar: "application/java-archive", json: "application/json", png: "image/png",
  jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp"
};
const normalizeType = value => TYPE_ALIASES.get(value) || value;

const ALLOWED_EXTERNAL_HOST = hostname => {
  const host = String(hostname || "").toLowerCase();
  return [
    "modrinth.com", "github.com",
    "githubusercontent.com", "mediafire.com", "dropbox.com"
  ].some(root => host === root || host.endsWith("." + root)) || host === "drive.google.com";
};

function safeExternalUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:" || !ALLOWED_EXTERNAL_HOST(url.hostname)) return null;
    if (url.username || url.password || (url.port && url.port !== "443")) return null;
    return url.href;
  } catch {
    return null;
  }
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers }
  });
}
function randomId() {
  return crypto.randomUUID().replaceAll("-", "");
}
function ext(name) {
  const part = String(name || "").split(".").pop() || "";
  return part.toLowerCase().replace(/[^a-z0-9]/g, "");
}
function cleanFileName(name) {
  return String(name || "download.bin").replace(/[\\/\r\n"\u0000-\u001f]/g, "_").slice(0, 120);
}
function text(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function publicItem(row) {
  if (!row) return null;
  let tags = [];
  try { tags = JSON.parse(row.tags_json || "[]"); } catch { tags = []; }
  const type = row.item_type;
  const category = PUBLIC_CATEGORIES[type] || type;
  const minecraftVersion = row.minecraft_version || "";
  const extension = ext(row.file_name);
  return {
    id: row.id, title: row.title, description: row.description,
    type, category,
    version: row.version, minecraft_version: minecraftVersion,
    minecraft_versions: minecraftVersion,
    source_launcher: row.source_launcher, tags,
    file_name: row.file_name, file_size: row.file_size,
    mime_type: MIME[extension] || "application/octet-stream",
    sha256: row.sha256,
    downloads: row.download_count, created_at: row.created_at,
    author: row.author_name || "Moon user",
    author_role: row.author_role || "user",
    author_role_label: ({
      owner: "Владелец проекта", admin: "Администратор",
      moderator: "Модератор", developer: "Разработчик", user: "Пользователь"
    })[row.author_role] || "Пользователь",
    author_role_description: ({
      owner: "Владелец Moon Launcher с полными правами проекта.",
      admin: "Официальный администратор Moon Launcher.",
      moderator: "Официальный модератор Moon Catalog.",
      developer: "Официальный разработчик Moon Launcher.",
      user: "Обычный пользователь Moon Account."
    })[row.author_role] || "Обычный пользователь Moon Account.",
    author_badge: row.author_role && row.author_role !== "user"
      ? ({ owner: "OWNER", admin: "ADMIN", moderator: "MOD", developer: "DEV" })[row.author_role]
      : "",
    author_verified: Boolean(row.author_role && row.author_role !== "user"),
    status: row.status,
    external_link: Boolean(row.external_url),
    download_url: "/api/catalog/" + row.id + "/download",
    screenshot_url: row.screenshot_key ? "/api/catalog/" + row.id + "/screenshot" : ""
  };
}
async function account(request, env) {
  if (!env.DB) return null;
  return getSessionUser(request, env);
}
async function listItems(url, env, user) {
  const requestedType = url.searchParams.get("type") || url.searchParams.get("category") || "";
  const type = normalizeType(requestedType);
  const search = text(url.searchParams.get("q"), 80);
  const own = url.searchParams.get("mine") === "1";
  const pending = url.searchParams.get("pending") === "1";
  const requestedLimit = Number(url.searchParams.get("limit") || 60);
  const limit = Number.isFinite(requestedLimit) ? Math.min(60, Math.max(1, Math.trunc(requestedLimit))) : 60;
  if (own && !user) return json({ error: "auth_required" }, 401);
  if (pending && (!user || !["owner", "admin", "moderator"].includes(user.role))) return json({ error: "forbidden" }, 403);
  if (own && pending) return json({ error: "invalid_filter" }, 400);
  let sql = `SELECT c.*, a.username AS author_name,
      CASE WHEN a.role IN ('owner', 'admin') THEN a.role ELSE COALESCE(sr.role, 'user') END AS author_role
    FROM moon_catalog_v2_items c
    JOIN accounts a ON a.id = c.owner_id
    LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id WHERE `;
  const values = [];
  if (pending) {
    sql += "c.status = 'pending' ";
  } else if (own) {
    sql += "c.owner_id = ? ";
    values.push(user.id);
  } else {
    sql += "c.status = 'approved' ";
  }
  if (type && !TYPES.has(type)) return json({ ok: false, error: "invalid_type", message: "Категория каталога не распознана." }, 400);
  if (type) {
    sql += "AND c.item_type = ? ";
    values.push(type);
  }
  if (search) {
    sql += "AND (c.title LIKE ? OR c.description LIKE ? OR c.tags_json LIKE ? " +
      "OR c.version LIKE ? OR c.minecraft_version LIKE ? OR c.source_launcher LIKE ? OR c.file_name LIKE ? OR a.username LIKE ?) ";
    const pattern = "%" + search + "%";
    values.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern);
  }
  sql += "ORDER BY c.created_at DESC LIMIT ?";
  values.push(limit);
  let result;
  try {
    result = await env.DB.prepare(sql).bind(...values).all();
  } catch (error) {
    // Older D1 databases can continue serving the public catalog until migration 0008 is applied.
    const legacySql = sql
      .replace(
        ",\n      CASE WHEN a.role IN ('owner', 'admin') THEN a.role ELSE COALESCE(sr.role, 'user') END AS author_role",
        ""
      )
      .replace("\n    LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id", "");
    result = await env.DB.prepare(legacySql).bind(...values).all();
  }
  const storageAvailable = Boolean(env.CATALOG_FILES);
  const publicList = !own && !pending;
  return json({
    ok: true,
    items: (result.results || []).map(publicItem),
    storage_available: storageAvailable,
    upload_enabled: storageAvailable,
    link_publish_enabled: true,
    upload_message: storageAvailable ? "" : "Прямая загрузка файлов пока отключена. Но можно отправлять ссылки на проекты Modrinth, GitHub, MediaFire и Dropbox — они сразу появятся в публичном каталоге после проверки допустимого HTTPS-адреса."
  }, 200, publicList ? { "Cache-Control": "public, max-age=10, s-maxage=30, stale-while-revalidate=60" } : {});
}
// Any authenticated Moon Account user can submit; only catalog moderation is restricted to owner/admin.
async function uploadItem(request, env, user) {
  if (!user) return json({ error: "auth_required", message: "Войди в Moon Account, чтобы публиковать материалы." }, 401);

  // Direct publishing is enabled for signed-in Moon Accounts. Limit bursts
  // per account so automatic publication cannot be used as an upload flood.
  const publishingSince = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const recent = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM moon_catalog_v2_items WHERE owner_id = ? AND created_at >= ?"
  ).bind(user.id, publishingSince).first();
  if (Number(recent?.total || 0) >= 5) {
    return json({
      error: "publish_rate_limited",
      message: "Можно опубликовать не больше 5 материалов за 10 минут. Попробуй немного позже."
    }, 429);
  }

  const length = Number(request.headers.get("Content-Length") || 0);
  if (length && length > MAX_FILE_BYTES + MAX_SCREENSHOT_BYTES + 64_000) {
    return json({ error: "file_too_large", message: "Размер публикации слишком большой. Файл — до 40 МБ, скриншот — до 4 МБ." }, 413);
  }

  let form;
  try { form = await request.formData(); }
  catch { return json({ error: "invalid_form", message: "Не удалось прочитать публикацию." }, 400); }

  const fileValue = form.get("file");
  const file = fileValue instanceof File && fileValue.size > 0 ? fileValue : null;
  const screenshotValue = form.get("screenshot");
  const screenshot = screenshotValue instanceof File && screenshotValue.size > 0 ? screenshotValue : null;
  const externalUrl = safeExternalUrl(form.get("download_url") || form.get("external_url"));
  if (file && externalUrl) {
    return json({ error: "choose_one_source", message: "Загрузи файл или укажи внешнюю ссылку — не оба варианта одновременно." }, 400);
  }
  if (!file && !externalUrl) {
    return json({ error: "missing_source", message: "Выбери файл или добавь HTTPS-ссылку на проект/файл с поддерживаемой платформы." }, 400);
  }
  if ((file || screenshot) && !env.CATALOG_FILES) {
    return json({ error: "catalog_storage_unavailable", message: "Файловое хранилище Moon Catalog пока недоступно." }, 503);
  }
  if (file && file.size > MAX_FILE_BYTES) {
    return json({ error: "file_too_large", message: "Максимальный размер основного файла — 40 МБ." }, 413);
  }
  if (screenshot && screenshot.size > MAX_SCREENSHOT_BYTES) {
    return json({ error: "screenshot_too_large", message: "Скриншот должен быть не больше 4 МБ." }, 413);
  }

  const itemType = normalizeType(text(form.get("type") || form.get("category"), 24));
  if (!TYPES.has(itemType)) return json({ error: "invalid_type" }, 400);
  const title = text(form.get("title"), 80);
  const description = text(form.get("description"), 1500);
  if (title.length < 3) return json({ error: "invalid_title", message: "Название должно содержать не менее 3 символов." }, 400);

  const version = text(form.get("version"), 32);
  const minecraftVersion = text(form.get("minecraft_version") || form.get("minecraft_versions"), 32);
  const sourceLauncher = text(form.get("source_launcher"), 32);
  let tags = [];
  try {
    const raw = JSON.parse(String(form.get("tags") || "[]"));
    if (Array.isArray(raw)) tags = raw.slice(0, 10).map(value => text(value, 24)).filter(Boolean);
  } catch { return json({ error: "invalid_tags" }, 400); }

  const bytes = file ? await file.arrayBuffer() : null;
  const extension = file ? ext(file.name) : "";
  const screenshotBytes = screenshot ? await screenshot.arrayBuffer() : null;
  const screenshotExtension = screenshot ? ext(screenshot.name) : "";
  const screenshotMime = screenshot
    ? (screenshot.type || ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" })[screenshotExtension] || "")
    : "";
  if (screenshot && (!["png", "jpg", "jpeg", "webp"].includes(screenshotExtension) ||
      !["image/png", "image/jpeg", "image/webp"].includes(screenshotMime))) {
    return json({ error: "invalid_screenshot", message: "Скриншот должен быть в формате PNG, JPG или WebP." }, 415);
  }
  if (file && !SAFE_EXTENSIONS[itemType].has(extension)) {
    return json({ error: "invalid_extension", message: "Формат файла не подходит для выбранной категории." }, 415);
  }
  if (file && ["layout", "customization"].includes(itemType) && extension === "json" && file.size > MAX_JSON_BYTES) {
    return json({ error: "json_too_large" }, 413);
  }
  if (file && extension === "json") {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(bytes));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid_json_shape");
      if (JSON.stringify(parsed).length > MAX_JSON_BYTES) throw new Error("json_too_large");
    } catch {
      return json({ error: "invalid_json_file", message: "Файл JSON повреждён или имеет неверный формат." }, 400);
    }
  }
  if (file && extension === "cryo") {
    const magic = new TextDecoder().decode(bytes.slice(0, 8));
    if (magic !== "CRYOPRE1") return json({ error: "invalid_cryo_file", message: "Файл не соответствует формату Cryogenic preset (.cryo)." }, 400);
  }

  const checksum = file ? await crypto.subtle.digest("SHA-256", bytes) : null;
  const sha256 = checksum
    ? [...new Uint8Array(checksum)].map(v => v.toString(16).padStart(2, "0")).join("")
    : "";
  const usedStorage = await env.DB.prepare(
    "SELECT COALESCE(SUM(file_size + screenshot_size), 0) AS total FROM moon_catalog_v2_items"
  ).first();
  const requestedStorage = (file ? file.size : 0) + (screenshot ? screenshot.size : 0);
  if (Number(usedStorage?.total || 0) + requestedStorage > MAX_CATALOG_STORAGE_BYTES) {
    return json({ error: "catalog_storage_quota", message: "Свободное место Moon Catalog временно закончилось. Удали старые материалы или попробуй позже." }, 507);
  }

  const id = randomId();
  const externalPath = externalUrl ? decodeURIComponent(new URL(externalUrl).pathname.split("/").pop() || "") : "";
  const filename = file
    ? cleanFileName(file.name)
    : cleanFileName(/\.[a-z0-9]{1,10}$/i.test(externalPath) ? externalPath : "external-source.url");
  const objectKey = file ? "catalog/" + id + "/" + randomId() + "-" + filename : "";
  const screenshotFilename = screenshot ? cleanFileName(screenshot.name) : "";
  const screenshotKey = screenshot
    ? "catalog/" + id + "/preview/" + randomId() + "-" + screenshotFilename
    : "";
  const now = new Date().toISOString();

  try {
    if (file) {
      await env.CATALOG_FILES.put(objectKey, bytes, {
        httpMetadata: {
          contentType: MIME[extension] || "application/octet-stream",
          contentDisposition: "attachment; filename*=UTF-8''" + encodeURIComponent(filename)
        },
        customMetadata: { sha256, uploadedBy: String(user.id), itemType }
      });
    }
    if (screenshot) {
      await env.CATALOG_FILES.put(screenshotKey, screenshotBytes, {
        httpMetadata: {
          contentType: screenshotMime,
          contentDisposition: "inline; filename*=UTF-8''" + encodeURIComponent(screenshotFilename)
        },
        customMetadata: { uploadedBy: String(user.id), itemType, purpose: "catalog-preview" }
      });
    }
    await env.DB.prepare(
      "INSERT INTO moon_catalog_v2_items " +
      "(id, owner_id, title, description, item_type, version, minecraft_version, source_launcher, " +
      "tags_json, file_name, object_key, external_url, screenshot_key, screenshot_size, file_size, sha256, download_count, status, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'approved', ?, ?)"
    ).bind(id, user.id, title, description, itemType, version, minecraftVersion, sourceLauncher,
      JSON.stringify(tags), filename, objectKey, externalUrl || "", screenshotKey,
      screenshot ? screenshot.size : 0, file ? file.size : 0, sha256, now, now).run();
  } catch {
    if (file && objectKey) await env.CATALOG_FILES.delete(objectKey).catch(() => {});
    if (screenshot && screenshotKey) await env.CATALOG_FILES.delete(screenshotKey).catch(() => {});
    return json({ error: "upload_failed", message: "Не удалось сохранить публикацию." }, 500);
  }
  return json({
    ok: true, id, status: "approved",
    source: file ? "file" : "external_link",
    message: file
      ? "Файл опубликован в Moon Catalog и уже доступен всем."
      : "Материал опубликован в Moon Catalog и уже доступен всем."
  }, 201);
}
async function downloadItem(id, env) {
  const item = await env.DB.prepare(
    "SELECT id, object_key, external_url, file_name, sha256 FROM moon_catalog_v2_items WHERE id = ? AND status = 'approved' LIMIT 1"
  ).bind(id).first();
  if (!item) return json({ error: "not_found" }, 404);

  if (item.external_url) {
    const destination = safeExternalUrl(item.external_url);
    if (!destination) return json({ error: "invalid_external_url" }, 410);
    await env.DB.prepare("UPDATE moon_catalog_v2_items SET download_count = download_count + 1 WHERE id = ?").bind(id).run();
    return new Response(null, {
      status: 302,
      headers: {
        "Location": destination,
        "Cache-Control": "private, max-age=0, no-store",
        "Referrer-Policy": "no-referrer"
      }
    });
  }

  if (!env.CATALOG_FILES) return json({ error: "catalog_storage_unavailable" }, 503);
  const object = await env.CATALOG_FILES.get(item.object_key);
  if (!object) return json({ error: "file_missing" }, 404);
  await env.DB.prepare("UPDATE moon_catalog_v2_items SET download_count = download_count + 1 WHERE id = ?").bind(id).run();
  const filename = cleanFileName(item.file_name);
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
      "Content-Length": String(object.size),
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(filename),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=0, no-store",
      "ETag": object.httpEtag || ""
    }
  });
}
async function downloadScreenshot(id, env) {
  const item = await env.DB.prepare(
    "SELECT screenshot_key FROM moon_catalog_v2_items WHERE id = ? AND status = 'approved' LIMIT 1"
  ).bind(id).first();
  if (!item || !item.screenshot_key) return json({ error: "not_found" }, 404);
  if (!env.CATALOG_FILES) return json({ error: "catalog_storage_unavailable" }, 503);
  const object = await env.CATALOG_FILES.get(item.screenshot_key);
  if (!object) return json({ error: "file_missing" }, 404);
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType || "image/jpeg",
      "Content-Length": String(object.size),
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
async function report(request, env, user, id) {
  if (!user) return json({ error: "auth_required" }, 401);
  const body = await request.json().catch(() => ({}));
  const reason = text(body.reason, 400);
  if (reason.length < 5) return json({ error: "invalid_reason" }, 400);
  const found = await env.DB.prepare("SELECT id FROM moon_catalog_v2_items WHERE id = ? AND status = 'approved'").bind(id).first();
  if (!found) return json({ error: "not_found" }, 404);
  await env.DB.prepare("INSERT INTO moon_catalog_v2_reports (item_id, reporter_id, reason, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, user.id, reason, new Date().toISOString()).run();
  return json({ ok: true }, 201);
}
async function moderate(request, env, user, id) {
  if (!user || !["owner", "admin", "moderator"].includes(user.role)) return json({ error: "forbidden" }, 403);
  const body = await request.json().catch(() => ({}));
  const status = text(body.status, 16);
  if (!["approved", "rejected"].includes(status)) return json({ error: "invalid_status" }, 400);
  const now = new Date().toISOString();
  const result = await env.DB.prepare("UPDATE moon_catalog_v2_items SET status = ?, updated_at = ? WHERE id = ? AND status IN ('pending', 'approved')")
    .bind(status, now, id).run();
  if (!result.meta?.changes) return json({ error: "not_found_or_already_reviewed" }, 404);
  return json({ ok: true, id, status });
}
export async function onRequest({ request, env }) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (!env.DB) return json({ error: "database_unavailable" }, 503);
  const user = await account(request, env);
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/catalog\/?/, "").replace(/\/$/, "");
    const segments = path ? path.split("/") : [];
    if (request.method === "GET" && segments.length === 0) return listItems(url, env, user);
    if (request.method === "POST" && segments.length === 0) {
      if (!sameOrigin(request)) return json({ error: "origin_denied" }, 403);
      return uploadItem(request, env, user);
    }
    if (request.method === "GET" && segments.length === 2 && segments[1] === "download") {
      return downloadItem(segments[0], env);
    }
    if (request.method === "GET" && segments.length === 2 && segments[1] === "screenshot") {
      return downloadScreenshot(segments[0], env);
    }
    if (request.method === "POST" && segments.length === 2 && segments[1] === "report") {
      if (!sameOrigin(request)) return json({ error: "origin_denied" }, 403);
      return report(request, env, user, segments[0]);
    }
    if (request.method === "POST" && segments.length === 2 && segments[1] === "moderate") {
      if (!sameOrigin(request)) return json({ error: "origin_denied" }, 403);
      return moderate(request, env, user, segments[0]);
    }
    return json({ error: "not_found" }, 404);
  } catch (error) {
    return json({ error: "internal_error", message: "Не удалось обработать запрос каталога." }, 500);
  }
}
