import { getSessionUser } from "../../_auth.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

export async function onRequestGet({ request, env }) {
  const user = await getSessionUser(request, env);
  if (!user || !["owner", "admin"].includes(user.role)) {
    return json({ ok: false, message: "Недостаточно прав для просмотра очереди." }, 403);
  }
  try {
    const result = await env.DB.prepare(
      "SELECT id, title, description, category, minecraft_versions, source_launcher, " +
      "file_name, file_size, created_at, owner_account_id " +
      "FROM moon_catalog_items WHERE status = 'pending' " +
      "ORDER BY created_at ASC LIMIT 100"
    ).all();
    return json({ ok: true, items: result.results || [] });
  } catch {
    return json({ ok: false, message: "Не удалось загрузить очередь модерации." }, 500);
  }
}
