import { getSessionUser, sameOrigin } from "../../_auth.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, message: "Недопустимый источник запроса." }, 403);
  const user = await getSessionUser(request, env);
  if (!user || !["owner", "admin"].includes(user.role)) {
    return json({ ok: false, message: "Недостаточно прав для модерации каталога." }, 403);
  }
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, message: "Некорректный запрос." }, 400); }
  const itemId = String(body.id || "");
  const status = String(body.status || "");
  const note = String(body.note || "").replace(/[\\\u0000-\u001f]/g, "").slice(0, 500);
  if (!/^[0-9a-f-]{36}$/i.test(itemId) || !["published", "rejected"].includes(status)) {
    return json({ ok: false, message: "Некорректные данные модерации." }, 400);
  }
  try {
    const result = await env.DB.prepare(
      "UPDATE moon_catalog_items SET status = ?, reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE id = ? AND status = 'pending'"
    ).bind(status, new Date().toISOString(), user.id, note, itemId).run();
    if (!result.meta?.changes) return json({ ok: false, message: "Материал не найден или уже проверен." }, 404);
    return json({ ok: true, status });
  } catch {
    return json({ ok: false, message: "Не удалось сохранить решение модератора." }, 500);
  }
}
