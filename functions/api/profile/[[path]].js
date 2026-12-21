const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=30, s-maxage=60" }
});

const ROLE_META = {
  owner: {
    label: "Владелец проекта", badge: "OWNER",
    description: "Владелец Moon Launcher. Полный доступ к консоли, панели, аккаунтам, ролям, каталогу и настройкам проекта."
  },
  admin: {
    label: "Администратор", badge: "ADMIN",
    description: "Официальный администратор Moon Launcher. Управляет сайтом и аккаунтами, но не может изменить роль владельца."
  },
  moderator: {
    label: "Модератор", badge: "MOD",
    description: "Официальный модератор Moon Catalog. Проверяет пользовательские публикации и принимает решения по каталогу."
  },
  developer: {
    label: "Разработчик", badge: "DEV",
    description: "Официальный разработчик Moon Launcher. Статус подтверждает участие в разработке, но не открывает административную консоль."
  },
  user: {
    label: "Пользователь", badge: "USER",
    description: "Обычный профиль Moon Account."
  }
};

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "database_unavailable" }, 503);
  const url = new URL(request.url);
  const username = decodeURIComponent(url.pathname.replace(/^\/api\/profile\/?/, "").replace(/\/$/, "")).trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) {
    return json({ ok: false, error: "invalid_username", message: "Некорректное имя Moon Account." }, 400);
  }
  let row;
  try {
    row = await env.DB.prepare(
      "SELECT a.username, a.role AS account_role, " +
      "CASE WHEN a.role IN ('owner', 'admin') THEN a.role ELSE COALESCE(sr.role, 'user') END AS role, " +
      "a.minecraft_username, a.minecraft_uuid, a.created_at " +
      "FROM accounts a LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id " +
      "WHERE a.username = ? COLLATE NOCASE LIMIT 1"
    ).bind(username).first();
  } catch {
    row = await env.DB.prepare(
      "SELECT username, role AS account_role, role, minecraft_username, minecraft_uuid, created_at " +
      "FROM accounts WHERE username = ? COLLATE NOCASE LIMIT 1"
    ).bind(username).first();
  }
  if (!row) return json({ ok: false, error: "profile_not_found" }, 404);
  const role = row.role || "user";
  const meta = ROLE_META[role] || ROLE_META.user;
  const verified = role !== "user";
  return json({
    ok: true,
    profile: {
      public_profile: true,
      username: row.username,
      role,
      role_label: meta.label,
      role_badge_label: meta.badge,
      role_description: meta.description,
      verification_badge: verified,
      verified,
      creator_badge: role === "owner" && Boolean(row.minecraft_uuid) &&
        String(row.minecraft_username || "").toLowerCase() === "nalune",
      created_at: row.created_at || ""
    }
  });
}
