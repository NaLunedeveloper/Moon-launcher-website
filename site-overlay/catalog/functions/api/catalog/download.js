const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

export async function onRequestGet({ request, env }) {
  if (!env.DB || !env.CATALOG_BUCKET) return json({ ok: false, message: "Хранилище каталога временно недоступно." }, 503);
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ ok: false, message: "Материал не найден." }, 404);

  try {
    const item = await env.DB.prepare(
      "SELECT file_key, file_name, mime_type, status FROM moon_catalog_items WHERE id = ? LIMIT 1"
    ).bind(id).first();
    if (!item || item.status !== "published") return json({ ok: false, message: "Материал не найден или ещё не опубликован." }, 404);
    const object = await env.CATALOG_BUCKET.get(item.file_key);
    if (!object) return json({ ok: false, message: "Файл больше недоступен." }, 404);

    await env.DB.prepare("UPDATE moon_catalog_items SET downloads = downloads + 1 WHERE id = ?").bind(id).run();
    const filename = String(item.file_name || "moon-catalog-file").replace(/[\\\r\n";]/g, "_").slice(0, 120);
    return new Response(object.body, {
      headers: {
        "Content-Type": item.mime_type || "application/octet-stream",
        "Content-Length": String(object.size),
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch {
    return json({ ok: false, message: "Не удалось скачать материал." }, 500);
  }
}
