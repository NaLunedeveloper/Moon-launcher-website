import { json } from "../../_utils.js";
import { getSessionUser, safeAccount } from "../../_auth.js";

export async function onRequestGet({ request, env }) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ authenticated: false, user: null }, 401);
  return json({ authenticated: true, user: safeAccount(user) });
}
