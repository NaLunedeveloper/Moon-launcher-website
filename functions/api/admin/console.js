import { json, readJson, requireRole, text } from "../../_utils.js";

const VERSION = "Moon Account API 1.0";
const HELP = [
  "/help — список команд",
  "/whoami — текущий аккаунт и роль",
  "/status — состояние API, D1, аккаунтов и сессий",
  "/version — версия Moon Account API",
  "/users — последние 30 аккаунтов",
  "/user <имя> — сведения об аккаунте",
  "/sessions <имя> — число активных сессий аккаунта",
  "/role <имя> <user|moderator|developer|admin> — назначить роль (только владелец)",
  "/catalog-queue — показать ожидающие проверки Moon Catalog",
  "/ban <имя> [причина] — заблокировать аккаунт",
  "/unban <имя> — снять блокировку",
  "/reset-login <имя> — сбросить блокировку входа",
  "/revoke-sessions <имя> — завершить сеансы аккаунта",
  "/announce <текст> — опубликовать объявление на сайте",
  "/clear-announcement — убрать объявление с сайта",
  "/audit — последние события безопасности"
].join("\n");

const MODERATOR_HELP = [
  "/help — список доступных команд",
  "/whoami — текущий Moon Account и роль",
  "/status — состояние API и каталога",
  "/version — версия Moon Account API",
  "/catalog-queue — число ожидающих публикаций"
].join("\n");

async function audit(env, actorId, action, details) {
  await env.DB.prepare("INSERT INTO audit_log (actor_id, action, details, created_at) VALUES (?, ?, ?, ?)")
    .bind(actorId, action, JSON.stringify(details || {}), new Date().toISOString()).run();
}

function output(lines, data = undefined) {
  return json({ ok: true, output: lines, ...(data === undefined ? {} : { data }) });
}

export async function onRequestPost({ request, env }) {
  const access = await requireRole(request, env, ["owner", "admin", "moderator"]);
  if (access.error) return access.error;
  try {
    const body = await readJson(request, 3000);
    const commandLine = text(body.command, 800, true);
    if (!commandLine) return json({ error: "empty_command", message: "Введи команду. Напиши /help для списка." }, 400);
    const normalized = commandLine.replace(/^\//, "");
    const separator = normalized.indexOf(" ");
    const command = (separator < 0 ? normalized : normalized.slice(0, separator)).toLowerCase();
    const argumentText = separator < 0 ? "" : normalized.slice(separator + 1).trim();
    const args = argumentText ? argumentText.split(/\s+/) : [];
    const actor = access.user;
    const now = new Date().toISOString();

    if (actor.role === "moderator" && !["help", "?", "whoami", "version", "status", "catalog-queue"].includes(command)) {
      return json({ error: "moderator_scope", message: "Модератору доступны только команды проверки статуса и очередь Moon Catalog." }, 403);
    }

    switch (command) {
      case "help":
      case "?":
        return output(actor.role === "moderator" ? MODERATOR_HELP : HELP);

      case "whoami":
        return output([
          `Аккаунт: ${actor.username}`,
          `Роль: ${({ owner: "Владелец проекта", admin: "Администратор", moderator: "Модератор", developer: "Разработчик", user: "Пользователь" })[actor.role] || "Пользователь"}`,
          `ID: ${actor.id}`,
          `Minecraft: ${actor.minecraft_username || "не привязан"}`,
          `Создан: ${actor.created_at}`
        ], { user: { id: actor.id, username: actor.username, role: actor.role } });

      case "version":
        return output([VERSION, "Канал: production", "Команды выполняются сервером с проверкой прав."]);

      case "catalog-queue": {
        const [count, rows] = await Promise.all([
          env.DB.prepare("SELECT COUNT(*) AS count FROM moon_catalog_v2_items WHERE status = 'pending'").first(),
          env.DB.prepare(
            "SELECT title, item_type, created_at FROM moon_catalog_v2_items WHERE status = 'pending' ORDER BY created_at ASC LIMIT 10"
          ).all()
        ]);
        const pending = rows.results || [];
        return output([
          "Ожидают проверки: " + (count?.count ?? 0),
          ...pending.map((item) => item.title + " · " + item.item_type + " · " + item.created_at)
        ]);
      }

      case "status": {
        const [accountCount, adminCount, sessionCount, announcementCount] = await Promise.all([
          env.DB.prepare("SELECT COUNT(*) AS count FROM accounts").first(),
          env.DB.prepare(
            "SELECT COUNT(*) AS count FROM accounts a LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id " +
            "WHERE (a.role IN ('owner', 'admin') OR (a.role = 'user' AND sr.role = 'moderator')) AND a.is_banned = 0"
          ).first(),
          env.DB.prepare("SELECT COUNT(*) AS count FROM sessions WHERE expires_at > ?").bind(now).first(),
          env.DB.prepare("SELECT COUNT(*) AS count FROM announcements WHERE is_active = 1").first()
        ]);
        return output([
          "Moon Launcher API: online",
          "D1: connected",
          `Аккаунтов: ${accountCount?.count ?? 0}`,
          `Администраторов и создателей: ${adminCount?.count ?? 0}`,
          `Активных сессий: ${sessionCount?.count ?? 0}`,
          `Активных объявлений: ${announcementCount?.count ?? 0}`
        ]);
      }

      case "users": {
        const result = await env.DB.prepare(
          "SELECT a.username, CASE WHEN a.role IN ('owner', 'admin') THEN a.role ELSE COALESCE(sr.role, 'user') END AS role, " +
          "a.is_banned, a.created_at, a.last_login_at FROM accounts a " +
          "LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id ORDER BY a.created_at DESC LIMIT 30"
        ).all();
        const users = result.results || [];
        return output(users.length ? users.map((user) =>
          `${user.username} | ${user.role} | ${user.is_banned ? "заблокирован" : "активен"} | вход: ${user.last_login_at || "ещё не входил"}`
        ) : ["Аккаунтов пока нет."], { users });
      }

      case "user": {
        const username = args[0];
        if (!username) return json({ error: "usage", message: "Использование: /user <имя>" }, 400);
        const user = await env.DB.prepare(
          "SELECT a.id, a.username, CASE WHEN a.role IN ('owner', 'admin') THEN a.role ELSE COALESCE(sr.role, 'user') END AS role, " +
          "a.minecraft_username, a.minecraft_uuid, a.is_banned, a.ban_reason, a.created_at, a.last_login_at " +
          "FROM accounts a LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id " +
          "WHERE a.username = ? COLLATE NOCASE LIMIT 1"
        ).bind(username).first();
        if (!user) return output([`Аккаунт ${username} не найден.`]);
        return output([
          `Имя: ${user.username}`,
          `Роль: ${user.role}`,
          `Статус: ${user.is_banned ? "заблокирован" : "активен"}`,
          `Minecraft-профиль: ${user.minecraft_username || "не привязан"}`,
          `Создан: ${user.created_at}`,
          `Последний вход: ${user.last_login_at || "нет"}`,
          ...(user.is_banned ? [`Причина блокировки: ${user.ban_reason || "не указана"}`] : [])
        ], { user });
      }

      case "sessions": {
        const username = args[0];
        if (!username) return json({ error: "usage", message: "Использование: /sessions <имя>" }, 400);
        const user = await env.DB.prepare("SELECT id, username FROM accounts WHERE username = ? COLLATE NOCASE LIMIT 1").bind(username).first();
        if (!user) return output([`Аккаунт ${username} не найден.`]);
        const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM sessions WHERE account_id = ? AND expires_at > ?")
          .bind(user.id, now).first();
        return output([`Активных сессий ${user.username}: ${count?.count ?? 0}`]);
      }

      case "role": {
        if (actor.role !== "owner") return json({ error: "owner_only", message: "Менять роли может только создатель проекта." }, 403);
        const [username, role] = args;
        const allowedRoles = ["user", "moderator", "developer", "admin"];
        if (!username || !allowedRoles.includes(role)) {
          return json({ error: "usage", message: "Использование: /role <имя> <user|moderator|developer|admin>. Назначить owner через команду нельзя." }, 400);
        }
        let target;
        try {
          target = await env.DB.prepare(
            "SELECT a.id, a.username, a.role AS account_role, sr.role AS staff_role " +
            "FROM accounts a LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id " +
            "WHERE a.username = ? COLLATE NOCASE LIMIT 1"
          ).bind(username).first();
        } catch {
          return json({ error: "roles_migration_required", message: "Сначала необходимо применить миграцию Moon Account 0008." }, 503);
        }
        if (!target) return output([`Аккаунт ${username} не найден.`]);
        if (target.account_role === "owner") return json({ error: "protected_owner", message: "Роль владельца нельзя изменить этой командой." }, 403);
        const previousRole = target.account_role === "admin" ? "admin" : (target.staff_role || "user");
        if (role === "admin" || role === "user") {
          await env.DB.prepare("UPDATE accounts SET role = ? WHERE id = ?").bind(role, target.id).run();
          await env.DB.prepare("DELETE FROM moon_account_staff_roles WHERE account_id = ?").bind(target.id).run();
        } else {
          await env.DB.prepare("UPDATE accounts SET role = 'user' WHERE id = ?").bind(target.id).run();
          await env.DB.prepare(
            "INSERT INTO moon_account_staff_roles (account_id, role, assigned_by, assigned_at, updated_at) VALUES (?, ?, ?, ?, ?) " +
            "ON CONFLICT(account_id) DO UPDATE SET role = excluded.role, assigned_by = excluded.assigned_by, updated_at = excluded.updated_at"
          ).bind(target.id, role, actor.id, now, now).run();
        }
        await audit(env, actor.id, "account_role_changed", {
          target: target.username, previous_role: previousRole, role
        });
        return output([`Роль ${target.username} изменена: ${previousRole} → ${role}.`]);
      }

      case "ban": {
        const username = args[0];
        if (!username) return json({ error: "usage", message: "Использование: /ban <имя> [причина]" }, 400);
        const target = await env.DB.prepare("SELECT id, username, role FROM accounts WHERE username = ? COLLATE NOCASE LIMIT 1").bind(username).first();
        if (!target) return output([`Аккаунт ${username} не найден.`]);
        if (target.role === "owner" || target.id === actor.id) return json({ error: "protected_account", message: "Нельзя заблокировать создателя проекта или собственный аккаунт." }, 403);
        if (target.role === "admin" && actor.role !== "owner") return json({ error: "owner_only", message: "Блокировать администратора может только создатель." }, 403);
        const reason = text(argumentText.slice(username.length).trim(), 240) || "Причина не указана";
        await env.DB.prepare("UPDATE accounts SET is_banned = 1, ban_reason = ?, banned_at = ? WHERE id = ?")
          .bind(reason, now, target.id).run();
        await env.DB.prepare("DELETE FROM sessions WHERE account_id = ?").bind(target.id).run();
        await audit(env, actor.id, "account_banned", { target: target.username, reason });
        return output([`Аккаунт ${target.username} заблокирован.`, `Причина: ${reason}`]);
      }

      case "unban": {
        const username = args[0];
        if (!username) return json({ error: "usage", message: "Использование: /unban <имя>" }, 400);
        const target = await env.DB.prepare("SELECT id, username, role FROM accounts WHERE username = ? COLLATE NOCASE LIMIT 1").bind(username).first();
        if (!target) return output([`Аккаунт ${username} не найден.`]);
        if (target.role === "owner") return json({ error: "protected_account", message: "Аккаунт создателя защищён." }, 403);
        if (target.role === "admin" && actor.role !== "owner") return json({ error: "owner_only", message: "Снимать блокировку администратора может только создатель." }, 403);
        await env.DB.prepare("UPDATE accounts SET is_banned = 0, ban_reason = '', banned_at = NULL WHERE id = ?").bind(target.id).run();
        await audit(env, actor.id, "account_unbanned", { target: target.username });
        return output([`Блокировка аккаунта ${target.username} снята.`]);
      }

      case "reset-login": {
        const username = args[0];
        if (!username) return json({ error: "usage", message: "Использование: /reset-login <имя>" }, 400);
        const target = await env.DB.prepare("SELECT id, username, role FROM accounts WHERE username = ? COLLATE NOCASE LIMIT 1").bind(username).first();
        if (!target) return output([`Аккаунт ${username} не найден.`]);
        if (target.role === "owner" || (target.role === "admin" && actor.role !== "owner")) {
          return json({ error: "owner_only", message: "Сброс блокировки входа для этой роли доступен только создателю." }, 403);
        }
        await env.DB.prepare("UPDATE accounts SET failed_login_count = 0, locked_until = NULL WHERE id = ?").bind(target.id).run();
        await audit(env, actor.id, "account_login_lock_reset", { target: target.username });
        return output([`Блокировка входа для ${target.username} сброшена.`]);
      }

      case "revoke-sessions": {
        const username = args[0];
        if (!username) return json({ error: "usage", message: "Использование: /revoke-sessions <имя>" }, 400);
        const target = await env.DB.prepare("SELECT id, username, role FROM accounts WHERE username = ? COLLATE NOCASE LIMIT 1").bind(username).first();
        if (!target) return output([`Аккаунт ${username} не найден.`]);
        if (target.id === actor.id || target.role === "owner") return json({ error: "protected_account", message: "Нельзя завершить собственный сеанс или сеансы создателя." }, 403);
        if (target.role === "admin" && actor.role !== "owner") return json({ error: "owner_only", message: "Завершать сеансы администратора может только создатель." }, 403);
        const result = await env.DB.prepare("DELETE FROM sessions WHERE account_id = ?").bind(target.id).run();
        await audit(env, actor.id, "account_sessions_revoked", { target: target.username, count: result.meta?.changes || 0 });
        return output([`Все активные сеансы ${target.username} завершены.`]);
      }

      case "announce": {
        if (!argumentText) return json({ error: "usage", message: "Использование: /announce <текст объявления>" }, 400);
        const message = text(argumentText, 500, true);
        await env.DB.prepare("INSERT INTO announcements (message, created_by, created_at, is_active) VALUES (?, ?, ?, 1)")
          .bind(message, actor.id, now).run();
        await env.DB.prepare("UPDATE announcements SET is_active = 0 WHERE id NOT IN (SELECT id FROM announcements ORDER BY created_at DESC LIMIT 5)").run();
        await audit(env, actor.id, "announcement_created", { length: message.length });
        return output(["Объявление опубликовано на сайте.", message]);
      }

      case "clear-announcement": {
        await env.DB.prepare("UPDATE announcements SET is_active = 0 WHERE is_active = 1").run();
        await audit(env, actor.id, "announcements_cleared", {});
        return output(["Публичное объявление удалено с главной страницы."]);
      }

      case "audit": {
        const result = await env.DB.prepare(
          `SELECT l.action, l.details, l.created_at, COALESCE(a.username, 'system') AS actor
             FROM audit_log l LEFT JOIN accounts a ON a.id = l.actor_id
            ORDER BY l.created_at DESC LIMIT 25`
        ).all();
        const rows = result.results || [];
        return output(rows.length ? rows.map((row) => `${row.created_at} | ${row.actor} | ${row.action} | ${row.details}`) : ["Журнал событий пока пуст."], { events: rows });
      }

      default:
        return json({ error: "unknown_command", message: `Неизвестная команда: ${command}. Напиши /help.` }, 400);
    }
  } catch (error) {
    const message = error.message === "invalid_json" ? "Некорректный запрос." : error.message === "request_too_large" ? "Слишком длинная команда." : "Не удалось выполнить команду.";
    return json({ error: "console_command_failed", message }, 400);
  }
}
