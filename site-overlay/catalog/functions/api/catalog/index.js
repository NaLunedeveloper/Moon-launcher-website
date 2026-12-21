const CATEGORIES = new Set([
  "builds", "resource-packs", "shaders", "mods", "modpacks",
  "layouts", "skins", "customization", "other"
]);

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, message: "Каталог временно недоступен." }, 503);
  const url = new URL(request.url);
  const category = url.searchParams.get("category") || "";
  const search = (url.searchParams.get("q") || "").trim().slice(0, 80);
  const limit = Math.min(60, Math.max(1, Number(url.searchParams.get("limit")) || 30));

  let sql = `SELECT id, title, description, category, minecraft_versions, source_launcher,
                    file_name, file_size, mime_type, sha256, downloads, created_at
               FROM moon_catalog_items
              WHERE status = 'published'`;
  const args = [];
  if (CATEGORIES.has(category)) {
    sql += " AND category = ?";
    args.push(category);
  }
  if (search) {
    sql += " AND (title LIKE ? OR description LIKE ? OR minecraft_versions LIKE ?)";
    const term = `%${search.replace(/[%_\\]/g, "\\$&")}%`;
    args.push(term, term, term);
  }
  sql += " ORDER BY created_at DESC LIMIT ?";
  args.push(limit);

  try {
    const result = await env.DB.prepare(sql).bind(...args).all();
    return json({
      ok: true,
      items: result.results || [],
      upload_enabled: Boolean(env.CATALOG_BUCKET)
    });
  } catch {
    return json({ ok: false, message: "Не удалось загрузить каталог." }, 500);
  }
}
