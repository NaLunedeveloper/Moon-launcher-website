import { json, readJson, text } from "../../_utils.js";
import { createSession, hashPassword, safeAccount, sameOrigin, sessionCookie } from "../../_auth.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin_denied", message: "Запрос отклонён проверкой источника." }, 403);
  if (!env.DB) return json({ error: "database_not_configured", message: "Сервис аккаунтов ещё не настроен." }, 503);
  try {
    const body = await readJson(request, 6000);
    const username = text(body.username, 16, true);
    const password = typeof body.password === "string" ? body.password : "";
    if (!username || !/^[A-Za-z0-9_]{3,16}$/.test(username)) {
      return json({ error: "invalid_username", message: "Имя должно содержать 3–16 латинских букв, цифр или знаков подчёркивания." }, 400);
    }
    if (password.length < 10 || password.length > 128) {
      return json({ error: "invalid_password", message: "Создай новый пароль длиной от 10 до 128 символов." }, 400);
    }

    // Registration never grants elevated roles. The creator role can only be
    // claimed after the official Minecraft Services API verifies profile NaLune.
    const role = "user";
    const passwordData = await hashPassword(password);
    const now = new Date().toISOString();
    const inserted = await env.DB.prepare(
      "INSERT INTO accounts (username, password_hash, password_salt, role, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(username, passwordData.hash, passwordData.salt, role, now, now).run();
    const accountId = inserted.meta?.last_row_id;
    if (!accountId) return json({ error: "account_create_failed", message: "Не удалось создать аккаунт. Попробуй ещё раз." }, 500);

    await env.DB.prepare(
      "INSERT INTO audit_log (actor_id, action, details, created_at) VALUES (?, ?, ?, ?)"
    ).bind(accountId, "account_register", JSON.stringify({ username }), now).run();
    const session = await createSession(env, accountId);
    const user = await env.DB.prepare(
      "SELECT id, username, role, minecraft_username, minecraft_uuid, created_at, last_login_at FROM accounts WHERE id = ?"
    ).bind(accountId).first();
    return json({ ok: true, access_token: session.token, token_type: "Bearer", expires_at: session.expiresAt, user: safeAccount(user) }, 201, { "Set-Cookie": sessionCookie(session.token) });
  } catch (error) {
    if (error.message?.includes("UNIQUE constraint failed")) {
      return json({ error: "registration_conflict", message: "Это имя уже занято. Выбери другое." }, 409);
    }
    const message = error.message === "invalid_json" ? "Некорректный JSON." : error.message === "request_too_large" ? "Слишком большой запрос." : "Не удалось создать аккаунт.";
    return json({ error: "register_failed", message }, 400);
  }
}
