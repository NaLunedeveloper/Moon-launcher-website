import { sha256, verifyPassword } from "../../_auth.js";

const ROOT = "/api/yggdrasil";
const TOKEN_TTL_DAYS = 30;
const JOIN_TTL_MS = 5 * 60 * 1000;
const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extra }
  });
}

function noContent(extra = {}) {
  return new Response(null, { status: 204, headers: { ...JSON_HEADERS, ...extra } });
}

function apiError(message, status = 403, error = "ForbiddenOperationException") {
  return json({ error, errorMessage: message }, status);
}

function randomHex(bytes = 32) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return [...values].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function uuid32() {
  return randomHex(16);
}

function normalizeId(value) {
  return String(value || "").replaceAll("-", "").toLowerCase();
}

async function bodyJson(request) {
  const raw = await request.text();
  if (raw.length > 12_000) throw new Error("request_too_large");
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw new Error("invalid_json");
  }
}

function profileFrom(row) {
  return { id: normalizeId(row.moon_profile_uuid), name: row.moon_profile_name };
}

function encodeBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function profileProperties(env, profileId, profileName) {
  const row = await env.DB.prepare(
    "SELECT png_sha256, model, updated_at FROM moon_skins WHERE profile_uuid = ? LIMIT 1"
  ).bind(normalizeId(profileId)).first();
  if (!row) return [];

  const texturePayload = {
    timestamp: Date.parse(row.updated_at) || Date.now(),
    profileId: normalizeId(profileId),
    profileName,
    textures: {
      SKIN: {
        url: "https://moon-launcher.pages.dev/api/yggdrasil/textures/" + row.png_sha256,
        ...(row.model === "slim" ? { metadata: { model: "slim" } } : {})
      }
    }
  };

  return [
    { name: "textures", value: encodeBase64(new TextEncoder().encode(JSON.stringify(texturePayload))) },
    { name: "uploadableTextures", value: "skin" }
  ];
}

async function uploadSkin({ request, env, profileId }) {
  const authorization = request.headers.get("Authorization") || "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  const token = await tokenRow(env, accessToken);
  if (!token || token.is_banned || normalizeId(token.profile_uuid) !== normalizeId(profileId)) {
    return apiError("Invalid token or profile.", 401);
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return apiError("Expected multipart/form-data with a PNG file.", 400, "IllegalArgumentException");
  }

  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function") {
    return apiError("Skin PNG file is missing.", 400, "IllegalArgumentException");
  }
  if (file.type && file.type !== "image/png") {
    return apiError("Skin must be a PNG image.", 400, "IllegalArgumentException");
  }
  if (file.size < 24 || file.size > 128 * 1024) {
    return apiError("Skin PNG must be between 24 bytes and 128 KiB.", 413, "IllegalArgumentException");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!signature.every((value, index) => bytes[index] === value)) {
    return apiError("Invalid PNG signature.", 400, "IllegalArgumentException");
  }
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (header.getUint32(16, false) !== 64 || header.getUint32(20, false) !== 64) {
    return apiError("Minecraft skin must be exactly 64x64 pixels.", 400, "IllegalArgumentException");
  }

  const modelInput = String(form.get("model") || "").toLowerCase();
  const model = modelInput === "slim" ? "slim" : "default";
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const pngSha256 = [...digest].map((value) => value.toString(16).padStart(2, "0")).join("");
  const pngBase64 = encodeBase64(bytes);
  const updatedAt = new Date().toISOString();

  await env.DB.prepare(
    "INSERT INTO moon_skins (profile_uuid, account_id, png_base64, png_sha256, model, updated_at) " +
    "VALUES (?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(profile_uuid) DO UPDATE SET " +
    "account_id = excluded.account_id, png_base64 = excluded.png_base64, " +
    "png_sha256 = excluded.png_sha256, model = excluded.model, updated_at = excluded.updated_at"
  ).bind(normalizeId(profileId), token.account_id, pngBase64, pngSha256, model, updatedAt).run();

  return noContent();
}

async function serveSkin({ env, hash }) {
  if (!/^[a-f0-9]{64}$/i.test(hash)) return new Response("Not found", { status: 404 });
  const row = await env.DB.prepare(
    "SELECT png_base64 FROM moon_skins WHERE png_sha256 = ? LIMIT 1"
  ).bind(hash.toLowerCase()).first();
  if (!row?.png_base64) return new Response("Not found", { status: 404 });

  const bytes = decodeBase64(row.png_base64);
  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

async function ensureProfile(env, account) {
  if (account.moon_profile_uuid && account.moon_profile_name) return account;
  const uuid = uuid32();
  const name = account.username;
  await env.DB.prepare(
    "UPDATE accounts SET moon_profile_uuid = COALESCE(moon_profile_uuid, ?), moon_profile_name = COALESCE(moon_profile_name, ?) WHERE id = ?"
  ).bind(uuid, name, account.id).run();
  const updated = await env.DB.prepare(
    "SELECT id, username, role, is_banned, moon_profile_uuid, moon_profile_name FROM accounts WHERE id = ? LIMIT 1"
  ).bind(account.id).first();
  return updated || account;
}

async function tokenRow(env, token) {
  if (typeof token !== "string" || token.length < 16 || token.length > 256) return null;
  const hash = await sha256(token);
  const now = new Date().toISOString();
  return env.DB.prepare(
    "SELECT t.token_hash, t.client_token, t.account_id, t.profile_uuid, t.expires_at, a.username, a.role, a.is_banned, a.moon_profile_uuid, a.moon_profile_name FROM yggdrasil_tokens t JOIN accounts a ON a.id = t.account_id WHERE t.token_hash = ? AND t.expires_at > ? LIMIT 1"
  ).bind(hash, now).first();
}

async function issueToken(env, account, profile, clientToken) {
  const accessToken = randomHex(32);
  const tokenHash = await sha256(accessToken);
  const expiresAt = new Date(Date.now() + TOKEN_TTL_DAYS * 86400_000).toISOString();
  await env.DB.prepare(
    "INSERT INTO yggdrasil_tokens (token_hash, client_token, account_id, profile_uuid, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(tokenHash, clientToken, account.id, profile.id, new Date().toISOString(), expiresAt).run();
  return { accessToken, clientToken, expiresAt };
}

function authResult(token, profile, account, requestUser = false) {
  const user = requestUser ? { id: profile.id, properties: [] } : undefined;
  return {
    accessToken: token.accessToken,
    clientToken: token.clientToken,
    availableProfiles: [profile],
    selectedProfile: profile,
    ...(user ? { user } : {})
  };
}

async function loginRateLimited(env, request) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipHash = await sha256(ip);
  const cutoff = new Date(Date.now() - 10 * 60_000).toISOString();
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS attempts FROM yggdrasil_login_failures WHERE ip_hash = ? AND created_at > ?"
  ).bind(ipHash, cutoff).first();
  return { ipHash, limited: Number(row?.attempts || 0) >= 10 };
}

async function authenticate({ request, env }) {
  const body = await bodyJson(request);
  if (body.agent && (body.agent.name !== "Minecraft" || Number(body.agent.version) !== 1)) {
    return apiError("Invalid agent.", 400, "IllegalArgumentException");
  }
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password || password.length > 128) {
    return apiError("Invalid credentials. Invalid username or password.");
  }

  const rate = await loginRateLimited(env, request);
  if (rate.limited) return apiError("Too many login attempts. Try again later.", 429, "RateLimitExceeded");

  const account = await env.DB.prepare(
    "SELECT id, username, password_hash, password_salt, role, is_banned, moon_profile_uuid, moon_profile_name FROM accounts WHERE username = ? COLLATE NOCASE LIMIT 1"
  ).bind(username).first();

  if (!account || account.is_banned || !(await verifyPassword(password, account.password_salt, account.password_hash))) {
    await env.DB.prepare(
      "INSERT INTO yggdrasil_login_failures (ip_hash, created_at) VALUES (?, ?)"
    ).bind(rate.ipHash, new Date().toISOString()).run();
    return apiError("Invalid credentials. Invalid username or password.");
  }

  await env.DB.prepare("DELETE FROM yggdrasil_login_failures WHERE ip_hash = ?").bind(rate.ipHash).run();
  const profiledAccount = await ensureProfile(env, account);
  const profile = profileFrom(profiledAccount);
  const clientToken = typeof body.clientToken === "string" && body.clientToken.length <= 128
    ? body.clientToken
    : uuid32();
  const token = await issueToken(env, profiledAccount, profile, clientToken);
  return json(authResult(token, profile, profiledAccount, body.requestUser === true));
}

async function refresh({ request, env }) {
  const body = await bodyJson(request);
  const old = await tokenRow(env, body.accessToken);
  if (!old || old.is_banned) return apiError("Invalid token.");
  if (body.clientToken && body.clientToken !== old.client_token) return apiError("Invalid token.");
  if (body.selectedProfile && normalizeId(body.selectedProfile.id) !== normalizeId(old.profile_uuid)) {
    return apiError("Invalid token.");
  }

  const profile = { id: normalizeId(old.profile_uuid), name: old.moon_profile_name };
  const account = { id: old.account_id, username: old.username, role: old.role };
  const clientToken = old.client_token;
  await env.DB.prepare("DELETE FROM yggdrasil_tokens WHERE token_hash = ?").bind(old.token_hash).run();
  const token = await issueToken(env, account, profile, clientToken);
  return json(authResult(token, profile, account, body.requestUser === true));
}

async function validate({ request, env }) {
  const body = await bodyJson(request);
  const row = await tokenRow(env, body.accessToken);
  if (!row || row.is_banned || (body.clientToken && body.clientToken !== row.client_token)) {
    return apiError("Invalid token.");
  }
  return noContent();
}

async function invalidate({ request, env }) {
  const body = await bodyJson(request);
  if (typeof body.accessToken !== "string" || body.accessToken.length > 256) return noContent();
  const hash = await sha256(body.accessToken);
  await env.DB.prepare("DELETE FROM yggdrasil_tokens WHERE token_hash = ?").bind(hash).run();
  return noContent();
}

async function signout({ request, env }) {
  const body = await bodyJson(request);
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const account = await env.DB.prepare(
    "SELECT id, password_hash, password_salt, is_banned FROM accounts WHERE username = ? COLLATE NOCASE LIMIT 1"
  ).bind(username).first();
  if (!account || account.is_banned || !(await verifyPassword(password, account.password_salt, account.password_hash))) {
    return apiError("Invalid credentials. Invalid username or password.");
  }
  await env.DB.prepare("DELETE FROM yggdrasil_tokens WHERE account_id = ?").bind(account.id).run();
  await env.DB.prepare("DELETE FROM yggdrasil_joins WHERE account_id = ?").bind(account.id).run();
  return noContent();
}

async function join({ request, env }) {
  const body = await bodyJson(request);
  const row = await tokenRow(env, body.accessToken);
  if (!row || row.is_banned) return apiError("Invalid token.");
  if (normalizeId(body.selectedProfile) !== normalizeId(row.profile_uuid)) return apiError("Invalid token.");
  const serverId = typeof body.serverId === "string" ? body.serverId : "";
  if (!serverId || serverId.length > 128) return apiError("Invalid serverId.", 400, "IllegalArgumentException");

  const now = new Date();
  const expiresAt = new Date(now.getTime() + JOIN_TTL_MS).toISOString();
  const ip = request.headers.get("CF-Connecting-IP") || "";
  await env.DB.prepare(
    "INSERT OR REPLACE INTO yggdrasil_joins (account_id, profile_uuid, server_id, ip_address, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(row.account_id, row.profile_uuid, serverId, ip, now.toISOString(), expiresAt).run();
  return noContent();
}

async function hasJoined({ request, env, url }) {
  const username = (url.searchParams.get("username") || "").trim();
  const serverId = url.searchParams.get("serverId") || "";
  const ip = url.searchParams.get("ip") || "";
  if (!username || !serverId) return noContent();
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    "SELECT a.moon_profile_uuid, a.moon_profile_name, j.account_id FROM yggdrasil_joins j JOIN accounts a ON a.id = j.account_id WHERE a.moon_profile_name = ? COLLATE NOCASE AND j.server_id = ? AND j.expires_at > ? LIMIT 1"
  ).bind(username, serverId, now).first();
  if (!row) return noContent();
  if (ip) {
    const join = await env.DB.prepare(
      "SELECT ip_address FROM yggdrasil_joins WHERE account_id = ? AND server_id = ? LIMIT 1"
    ).bind(row.account_id, serverId).first();
    if (join?.ip_address && join.ip_address !== ip) return noContent();
  }
  const id = normalizeId(row.moon_profile_uuid);
  const properties = await profileProperties(env, id, row.moon_profile_name);
  return json({ id, name: row.moon_profile_name, properties });
}

async function profile({ env, profileId }) {
  const id = normalizeId(profileId);
  if (!/^[a-f0-9]{32}$/.test(id)) return apiError("Invalid profile ID.", 400, "IllegalArgumentException");
  const row = await env.DB.prepare(
    "SELECT moon_profile_uuid, moon_profile_name FROM accounts WHERE REPLACE(LOWER(moon_profile_uuid), '-', '') = ? LIMIT 1"
  ).bind(id).first();
  if (!row) return noContent();
  const properties = await profileProperties(env, id, row.moon_profile_name);
  return json({ id, name: row.moon_profile_name, properties });
}

export async function onRequest({ request, env }) {
  const headers = { "X-Authlib-Injector-API-Location": new URL(ROOT + "/", request.url).toString() };
  if (request.method === "OPTIONS") return noContent(headers);
  if (!env.DB) return apiError("Moon Account service is unavailable.", 503, "ServiceUnavailable");
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/yggdrasil\/?/, "").replace(/\/$/, "");
    const route = request.method + " " + path;

    if (request.method === "GET" && path === "") {
      return json({
        meta: {
          serverName: "Moon Account",
          implementationName: "Moon Yggdrasil",
          implementationVersion: "1.0.0-alpha",
          links: { homepage: "https://moon-launcher.pages.dev/", register: "https://moon-launcher.pages.dev/account/" },
          feature: { non_email_login: true }
        },
        skinDomains: ["moon-launcher.pages.dev"]
      }, 200, headers);
    }
    const uploadMatch = path.match(/^\/?api\/user\/profile\/([a-f0-9-]{32,36})\/skin$/i);
    if (request.method === "PUT" && uploadMatch) {
      return uploadSkin({ request, env, profileId: uploadMatch[1] });
    }
    const textureMatch = path.match(/^textures\/([a-f0-9]{64})$/i);
    if (request.method === "GET" && textureMatch) {
      return serveSkin({ env, hash: textureMatch[1] });
    }
    if (route === "POST authserver/authenticate") return authenticate({ request, env });
    if (route === "POST authserver/refresh") return refresh({ request, env });
    if (route === "POST authserver/validate") return validate({ request, env });
    if (route === "POST authserver/invalidate") return invalidate({ request, env });
    if (route === "POST authserver/signout") return signout({ request, env });
    if (route === "POST sessionserver/session/minecraft/join") return join({ request, env });
    if (request.method === "GET" && path === "sessionserver/session/minecraft/hasJoined") {
      return hasJoined({ request, env, url });
    }
    const match = path.match(/^sessionserver\/session\/minecraft\/profile\/([a-f0-9-]{32,36})$/i);
    if (request.method === "GET" && match) return profile({ env, profileId: match[1] });
    return apiError("Not found.", 404, "NotFound");
  } catch (error) {
    if (error.message === "invalid_json" || error.message === "request_too_large") {
      return apiError(error.message === "invalid_json" ? "Invalid JSON." : "Request too large.", 400, "IllegalArgumentException");
    }
    return apiError("Moon Yggdrasil service error.", 500, "InternalServerError");
  }
}
