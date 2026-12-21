import { json } from "../../_utils.js";
import { clearSessionCookie, revokeSession, sameOrigin } from "../../_auth.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin_denied", message: "Запрос отклонён проверкой источника." }, 403);
  await revokeSession(request, env);
  return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
}
