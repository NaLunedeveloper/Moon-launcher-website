import { json, readJson, requireRole } from "../../_utils.js";
import { safeAccount } from "../../_auth.js";

function formatUuid(value) {
  const compact = String(value || "").replace(/-/g, "").toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(compact)) return null;
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
}

export async function onRequestPost({ request, env }) {
  const access = await requireRole(request, env, ["owner", "admin", "moderator", "developer", "user"]);
  if (access.error) return access.error;
  try {
    const body = await readJson(request, 7000);
    const minecraftAccessToken = typeof body.minecraft_access_token === "string" ? body.minecraft_access_token : "";
    if (minecraftAccessToken.length < 20 || minecraftAccessToken.length > 5000) {
      return json({ error: "invalid_minecraft_token", message: "Нет действующего токена Microsoft/Minecraft. Сначала войди в Microsoft в лаунчере." }, 400);
    }

    // The supplied access token is used only for this official profile lookup.
    // It is never stored, returned, or written to logs.
    const verification = await fetch("https://api.minecraftservices.com/minecraft/profile", {
      method: "GET",
      headers: { Authorization: `Bearer ${minecraftAccessToken}`, Accept: "application/json" },
    });
    if (!verification.ok) {
      return json({ error: "minecraft_verification_failed", message: "Minecraft Services не подтвердил аккаунт. Обнови вход Microsoft в лаунчере." }, 401);
    }
    const profile = await verification.json();
    const minecraftUuid = formatUuid(profile.id);
    const minecraftUsername = typeof profile.name === "string" ? profile.name : "";
    if (!minecraftUuid || !/^[A-Za-z0-9_]{3,16}$/.test(minecraftUsername)) {
      return json({ error: "invalid_minecraft_profile", message: "Minecraft Services вернул некорректный профиль." }, 502);
    }

    const actor = access.user;
    const currentAccountRole = actor.account_role || actor.role;
    const isCreatorMinecraftProfile = minecraftUsername.toLowerCase() === "nalune";
    let resultingRole = currentAccountRole;

    if (currentAccountRole === "owner" && !isCreatorMinecraftProfile) {
      return json({ error: "creator_profile_mismatch", message: "Аккаунт создателя можно связать только с подтверждённым Minecraft-профилем NaLune." }, 403);
    }

    // Name alone is not proof: promotion happens only after the Minecraft
    // Services request above returned the real profile UUID and exact name.
    // The database's one-owner constraint protects this claim from races.
    if (isCreatorMinecraftProfile && actor.role !== "owner") {
      const currentOwner = await env.DB.prepare(
        "SELECT id FROM accounts WHERE role = 'owner' AND id != ? LIMIT 1"
      ).bind(actor.id).first();
      if (currentOwner) {
        return json({ error: "owner_already_claimed", message: "Профиль создателя уже связан с другим Moon Account. Обратись к владельцу проекта." }, 409);
      }
      resultingRole = "owner";
    }

    await env.DB.prepare(
      "UPDATE accounts SET minecraft_username = ?, minecraft_uuid = ?, offline_minecraft_username = NULL, role = ? WHERE id = ?"
    ).bind(minecraftUsername, minecraftUuid, resultingRole, actor.id).run();
    if (resultingRole === "owner") {
      await env.DB.prepare("DELETE FROM moon_account_staff_roles WHERE account_id = ?").bind(actor.id).run().catch(() => {});
    }
    await env.DB.prepare(
      "INSERT INTO audit_log (actor_id, action, details, created_at) VALUES (?, ?, ?, ?)"
    ).bind(actor.id, resultingRole === "owner" && actor.role !== "owner" ? "owner_verified_claim" : "minecraft_profile_linked", JSON.stringify({ minecraft_username: minecraftUsername, minecraft_uuid: minecraftUuid, role: resultingRole }), new Date().toISOString()).run();

    let updated;
    try {
      updated = await env.DB.prepare(
        "SELECT a.id, a.username, a.role AS account_role, " +
        "CASE WHEN a.role IN ('owner', 'admin') THEN a.role ELSE COALESCE(sr.role, 'user') END AS role, " +
        "sr.role AS staff_role, a.minecraft_username, a.minecraft_uuid, a.offline_minecraft_username, a.created_at, a.last_login_at " +
        "FROM accounts a LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id WHERE a.id = ?"
      ).bind(actor.id).first();
    } catch {
      updated = await env.DB.prepare(
        "SELECT id, username, role, role AS account_role, minecraft_username, minecraft_uuid, offline_minecraft_username, created_at, last_login_at FROM accounts WHERE id = ?"
      ).bind(actor.id).first();
    }
    return json({ ok: true, user: safeAccount(updated), message: resultingRole === "owner" && actor.role !== "owner" ? "Minecraft-профиль NaLune подтверждён. Роль создателя активирована." : `Minecraft-профиль ${minecraftUsername} подтверждён и связан с Moon Account.` });
  } catch (error) {
    if (error.message?.includes("UNIQUE constraint failed")) {
      return json({ error: "minecraft_profile_already_linked", message: "Этот Minecraft-профиль уже связан с другим Moon Account." }, 409);
    }
    const message = error.message === "invalid_json" ? "Некорректный запрос." : "Не удалось связать Minecraft-профиль.";
    return json({ error: "minecraft_link_failed", message }, 400);
  }
}
