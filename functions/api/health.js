import { json } from "../_utils.js";

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ ok: false, database: "not_configured", service: "Moon Launcher API", message: "Подключи PostgreSQL к проекту Layero." }, 503);
  try {
    await env.DB.prepare("SELECT 1").first();
    return json({ ok: true, database: "connected", service: "Moon Launcher API" });
  } catch {
    return json({ ok: false, database: "unavailable", service: "Moon Launcher API" }, 503);
  }
}
