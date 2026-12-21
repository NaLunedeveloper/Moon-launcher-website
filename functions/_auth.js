const encoder = new TextEncoder();
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const SESSION_COOKIE = "moon_session";
// Cloudflare Workers Web Crypto rejects PBKDF2 iteration counts above 100,000.
const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes) {
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value) {
  if (!/^(?:[a-f0-9]{2})+$/i.test(value)) throw new Error("invalid_hex");
  return new Uint8Array(value.match(/.{2}/g).map((part) => Number.parseInt(part, 16)));
}

function randomHex(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export async function hashPassword(password, saltHex = randomHex(16)) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: hexToBytes(saltHex), iterations: PBKDF2_ITERATIONS, hash: "SHA-256" }, material, 256);
  return { salt: saltHex, hash: bytesToHex(new Uint8Array(bits)), iterations: PBKDF2_ITERATIONS };
}

export async function verifyPassword(password, salt, expectedHash) {
  const actual = await hashPassword(password, salt);
  if (actual.hash.length !== expectedHash.length) return false;
  let difference = 0;
  for (let index = 0; index < actual.hash.length; index += 1) {
    difference |= actual.hash.charCodeAt(index) ^ expectedHash.charCodeAt(index);
  }
  return difference === 0;
}

export function getRawSessionToken(request) {
  const authorization = request.headers.get("Authorization") || "";
  if (authorization.startsWith("Bearer ")) return authorization.slice(7).trim();
  const cookie = request.headers.get("Cookie") || "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return "";
}

export function sessionCookie(token, maxAge = SESSION_SECONDS) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

export async function createSession(env, accountId) {
  const token = randomHex(32);
  const tokenHash = await sha256(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_SECONDS * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
  ).bind(tokenHash, accountId, now.toISOString(), expiresAt).run();
  return { token, expiresAt };
}

export async function getSessionUser(request, env) {
  if (!env.DB) return null;
  const token = getRawSessionToken(request);
  if (!token || token.length > 256) return null;
  const tokenHash = await sha256(token);
  const now = new Date().toISOString();
  let row;
  try {
    row = await env.DB.prepare(
      `SELECT a.id, a.username, a.role AS account_role,
              CASE WHEN a.role IN ('owner', 'admin') THEN a.role ELSE COALESCE(sr.role, 'user') END AS role,
              sr.role AS staff_role,
              a.minecraft_username, a.minecraft_uuid, a.offline_minecraft_username,
              a.is_banned, a.ban_reason, a.created_at, a.last_login_at,
              s.expires_at
         FROM sessions s
         JOIN accounts a ON a.id = s.account_id
         LEFT JOIN moon_account_staff_roles sr ON sr.account_id = a.id
        WHERE s.token_hash = ? AND s.expires_at > ?
        LIMIT 1`
    ).bind(tokenHash, now).first();
  } catch {
    // Keep existing accounts working before the optional staff-role migration is applied.
    row = await env.DB.prepare(
      `SELECT a.id, a.username, a.role, a.role AS account_role,
              a.minecraft_username, a.minecraft_uuid, a.offline_minecraft_username,
              a.is_banned, a.ban_reason, a.created_at, a.last_login_at,
              s.expires_at
         FROM sessions s JOIN accounts a ON a.id = s.account_id
        WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1`
    ).bind(tokenHash, now).first();
  }
  if (!row || row.is_banned) return null;
  return row;
}

export async function revokeSession(request, env) {
  if (!env.DB) return;
  const token = getRawSessionToken(request);
  if (!token || token.length > 256) return;
  const tokenHash = await sha256(token);
  await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
}

export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function safeAccount(row) {
  if (!row) return null;
  const role = row.role === "user" && ["moderator", "developer"].includes(row.staff_role)
    ? row.staff_role
    : (row.role || "user");
  const roles = {
    owner: {
      label: "Владелец проекта", badge: "OWNER",
      description: "Владелец Moon Launcher. Полный доступ к консоли, панели, аккаунтам, ролям, каталогу и настройкам проекта."
    },
    admin: {
      label: "Администратор", badge: "ADMIN",
      description: "Официальный администратор Moon Launcher. Может управлять сайтом, публикациями и аккаунтами. Не может передать или снять роль владельца."
    },
    moderator: {
      label: "Модератор", badge: "MOD",
      description: "Официальный модератор Moon Catalog. Может просматривать очередь и одобрять или отклонять пользовательские публикации. Не управляет аккаунтами и ролями."
    },
    developer: {
      label: "Разработчик", badge: "DEV",
      description: "Официальный разработчик Moon Launcher. Роль подтверждает участие в разработке, но сама по себе не открывает административную консоль."
    },
    user: {
      label: "Пользователь", badge: "USER",
      description: "Обычный профиль Moon Account. Может пользоваться лаунчером и отправлять материалы в Moon Catalog, но не имеет доступа к административной консоли."
    }
  };
  const meta = roles[role] || roles.user;
  const isOfficial = role !== "user";
  return {
    id: row.id,
    username: row.username,
    role,
    role_label: meta.label,
    role_badge_label: meta.badge,
    role_description: meta.description,
    verification_badge: isOfficial,
    verified: isOfficial,
    minecraft_username: row.minecraft_username || "",
    offline_minecraft_username: row.offline_minecraft_username || "",
    minecraft_uuid: row.minecraft_uuid || "",
    minecraft_verified: Boolean(row.minecraft_username && row.minecraft_uuid),
    minecraft_account_type: row.minecraft_username && row.minecraft_uuid
      ? "microsoft"
      : row.offline_minecraft_username
        ? "offline"
        : row.minecraft_username
          ? "unverified"
          : null,
    creator_badge: row.role === "owner" && Boolean(row.minecraft_uuid) && String(row.minecraft_username || "").toLowerCase() === "nalune",
    created_at: row.created_at,
    last_login_at: row.last_login_at || null,
    permissions: {
      admin_console: ["owner", "admin", "moderator"].includes(role),
      manage_roles: role === "owner",
      manage_site: role === "owner" || role === "admin",
      manage_users: role === "owner" || role === "admin",
      moderate_catalog: ["owner", "admin", "moderator"].includes(role),
      developer_tools: ["owner", "admin", "developer"].includes(role)
    }
  };
}
