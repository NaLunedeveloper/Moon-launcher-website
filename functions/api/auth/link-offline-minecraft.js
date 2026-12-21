import { json, readJson, requireRole } from "../../_utils.js";
import { safeAccount } from "../../_auth.js";

export async function onRequestPost({ request, env }) {
  const access = await requireRole(request, env, ["owner", "admin", "moderator", "developer", "user"]);
  if (access.error) return access.error;

  try {
    const body = await readJson(request, 3000);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) {
      return json({
        error: "invalid_offline_profile",
        message: "Имя офлайн-профиля должно содержать 3–16 латинских букв, цифр или знаков подчёркивания."
      }, 400);
    }

    // Offline names are user-supplied and cannot prove Minecraft ownership.
    // Store separately from the verified Microsoft profile and never grant roles.
    await env.DB.prepare(
      "UPDATE accounts SET offline_minecraft_username = ? WHERE id = ?"
    ).bind(username, access.user.id).run();

    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO audit_log (actor_id, action, details, created_at) VALUES (?, ?, ?, ?)"
    ).bind(
      access.user.id,
      "offline_minecraft_profile_linked",
      JSON.stringify({ username, verified: false }),
      now
    ).run();

    let updated;
    try {
      updated = await env.DB.prepare(
        "SELECT a.id, a.username, a.role AS account_role, " +
        "CASE WHEN a.role IN ('owner', 'admin') THEN a.role ELSE COALESCE(sr.role, 'user') END AS role, " +
        "sr.role AS staff_role, a.minecraft_username, a.minecraft_uuid, a.offline_minecraft_username, a.created_at, a.last_login_at " +
        "FROM accounts a LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id WHERE a.id = ?"
      ).bind(access.user.id).first();
    } catch {
      updated = await env.DB.prepare(
        "SELECT id, username, role, role AS account_role, minecraft_username, minecraft_uuid, offline_minecraft_username, created_at, last_login_at " +
        "FROM accounts WHERE id = ?"
      ).bind(access.user.id).first();
    }

    return json({
      ok: true,
      user: safeAccount(updated),
      message: `Офлайн-профиль ${username} сохранён. Имя не проверено Minecraft Services; права Moon Account не изменены.`
    });
  } catch (error) {
    const message = error.message === "invalid_json"
      ? "Некорректный запрос."
      : "Не удалось сохранить офлайн-профиль.";
    return json({ error: "offline_profile_link_failed", message }, 400);
  }
}
