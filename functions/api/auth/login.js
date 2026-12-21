import { json, readJson, text } from "../../_utils.js";
import { createSession, safeAccount, sameOrigin, sessionCookie, verifyPassword } from "../../_auth.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin_denied", message: "Запрос отклонён проверкой источника." }, 403);
  if (!env.DB) return json({ error: "database_not_configured", message: "Сервис аккаунтов ещё не настроен." }, 503);
  try {
    const body = await readJson(request, 6000);
    const username = text(body.username, 16, true);
    const password = typeof body.password === "string" ? body.password : "";
    if (!username || !password || password.length > 128) return json({ error: "invalid_credentials", message: "Неверное имя пользователя или пароль." }, 401);

    const account = await env.DB.prepare(
      "SELECT id, username, password_hash, password_salt, role, is_banned, ban_reason, failed_login_count, locked_until FROM accounts WHERE username = ? COLLATE NOCASE LIMIT 1"
    ).bind(username).first();
    if (!account) return json({ error: "invalid_credentials", message: "Неверное имя пользователя или пароль." }, 401);
    const now = new Date();
    if (account.locked_until && new Date(account.locked_until).getTime() > now.getTime()) {
      return json({ error: "login_temporarily_locked", message: "Слишком много попыток. Подожди 15 минут и попробуй снова." }, 429);
    }
    if (account.is_banned) return json({ error: "account_banned", message: "Аккаунт ограничен администратором. Обратись в поддержку проекта." }, 403);

    const valid = await verifyPassword(password, account.password_salt, account.password_hash);
    if (!valid) {
      const failures = (account.failed_login_count || 0) + 1;
      const lockedUntil = failures >= 5 ? new Date(now.getTime() + 15 * 60 * 1000).toISOString() : null;
      await env.DB.prepare("UPDATE accounts SET failed_login_count = ?, locked_until = ? WHERE id = ?")
        .bind(lockedUntil ? 0 : failures, lockedUntil, account.id).run();
      return json({ error: "invalid_credentials", message: lockedUntil ? "Слишком много неверных попыток. Вход временно заблокирован на 15 минут." : "Неверное имя пользователя или пароль." }, lockedUntil ? 429 : 401);
    }

    const timestamp = now.toISOString();
    await env.DB.prepare("UPDATE accounts SET failed_login_count = 0, locked_until = NULL, last_login_at = ? WHERE id = ?")
      .bind(timestamp, account.id).run();
    const session = await createSession(env, account.id);
    let user;
    try {
      user = await env.DB.prepare(
        "SELECT a.id, a.username, a.role AS account_role, " +
        "CASE WHEN a.role IN ('owner', 'admin') THEN a.role ELSE COALESCE(sr.role, 'user') END AS role, " +
        "sr.role AS staff_role, a.minecraft_username, a.minecraft_uuid, a.offline_minecraft_username, a.created_at, a.last_login_at " +
        "FROM accounts a LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id WHERE a.id = ?"
      ).bind(account.id).first();
    } catch {
      user = await env.DB.prepare(
        "SELECT id, username, role, role AS account_role, minecraft_username, minecraft_uuid, created_at, last_login_at FROM accounts WHERE id = ?"
      ).bind(account.id).first();
    }
    await env.DB.prepare("INSERT INTO audit_log (actor_id, action, details, created_at) VALUES (?, 'account_login', '{}', ?)")
      .bind(account.id, timestamp).run();
    return json({ ok: true, access_token: session.token, token_type: "Bearer", expires_at: session.expiresAt, user: safeAccount(user) }, 200, { "Set-Cookie": sessionCookie(session.token) });
  } catch (error) {
    const message = error.message === "invalid_json" ? "Некорректный JSON." : error.message === "request_too_large" ? "Слишком большой запрос." : "Не удалось выполнить вход.";
    return json({ error: "login_failed", message }, 400);
  }
}
