import { getSessionUser } from "../../_auth.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

export async function onRequestGet({ request, env }) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ ok: false, message: "Войди в Moon Account." }, 401);
  try {
    const result = await env.DB.prepare(
      `SELECT id, title, description, category, minecraft_versions, source_launcher,
              file_name, file_size, status, downloads, created_at, review_note
         FROM moon_catalog_items
        WHERE owner_account_id = ?
        ORDER BY created_at DESC LIMIT 50`
    ).bind(user.id).all();
    return json({ ok: true, items: result.results || [] });
  } catch {
    return json({ ok: false, message: "Не удалось загрузить твои публикации." }, 500);
  }
}
