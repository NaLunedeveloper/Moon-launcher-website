import { getSessionUser } from "./_auth.js";

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers }
  });
}

export function unavailable(message = "Сервис временно не настроен.") {
  return json({ error: "service_unavailable", message }, 503);
}

export async function readJson(request, maxBytes = 16000) {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maxBytes) throw new Error("request_too_large");
  try { return JSON.parse(raw); } catch { throw new Error("invalid_json"); }
}

export function text(value, maxLength, required = false) {
  const result = typeof value === "string" ? value.trim() : "";
  if (required && !result) return null;
  return result.slice(0, maxLength);
}

export function slugify(value) {
  const ascii = String(value ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const slug = ascii.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 90);
  return slug || `item-${crypto.randomUUID().slice(0, 8)}`;
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  let difference = a.length ^ b.length;
  const maxLength = Math.max(a.length, b.length);
  for (let index = 0; index < maxLength; index += 1) {
    difference |= (a.charCodeAt(index % (a.length || 1)) || 0) ^ (b.charCodeAt(index % (b.length || 1)) || 0);
  }
  return difference === 0;
}

export async function requireAdmin(request, env) {
  if (!env.DB) return json({ error: "database_not_configured", message: "База Moon Account в Layero не подключена." }, 503);
  const user = await getSessionUser(request, env);
  if (user && ["owner", "admin"].includes(user.role)) return null;
  if (user) return json({ error: "forbidden", message: "Для этой операции нужны права администратора." }, 403);
  return json({ error: "unauthorized", message: "Войди в Moon Account с правами администратора." }, 401);
}

export async function requireRole(request, env, roles = ["owner", "admin"]) {
  if (!env.DB) return { error: json({ error: "database_not_configured", message: "База Moon Account в Layero не подключена." }, 503) };
  const user = await getSessionUser(request, env);
  if (!user) return { error: json({ error: "unauthorized", message: "Сеанс истёк. Войди в аккаунт снова." }, 401) };
  if (!roles.includes(user.role)) return { user, error: json({ error: "forbidden", message: "Недостаточно прав для этой команды." }, 403) };
  return { user, error: null };
}

export function validHttpsUrl(value, optional = false) {
  if (!value && optional) return true;
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}
