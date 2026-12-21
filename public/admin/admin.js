const $ = (selector) => document.querySelector(selector);
const TOKEN_KEY = "moonAccessToken";
let adminToken = sessionStorage.getItem(TOKEN_KEY) || "";
const authMessage = $("#authMessage");
const formMessage = $("#formMessage");
const escapeText = (value) => String(value ?? "").trim();
function setMessage(element, message, error = false) { element.textContent = message; element.style.color = error ? "#ff9baf" : "#8ee2c1"; }
async function api(path, payload) {
  const response = await fetch(`/api/admin/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${adminToken}` },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || `HTTP ${response.status}`);
  return result;
}
async function connect() {
  const candidate = adminToken || sessionStorage.getItem(TOKEN_KEY) || "";
  if (!candidate) throw new Error("Сначала войди в Moon Account.");
  const response = await fetch("/api/auth/me", { headers: { Authorization: `Bearer ${candidate}` }, credentials: "same-origin" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.user) throw new Error("Сеанс истёк. Войди снова.");
  if (!data.user.permissions?.admin_console) throw new Error("У этого аккаунта нет прав администратора.");
  adminToken = candidate;
  sessionStorage.setItem(TOKEN_KEY, candidate);
  $("#workspace").classList.remove("hidden");
  $("#authPanel").classList.add("hidden");
  setMessage(authMessage, `Доступ подтверждён: ${data.user.username} · ${data.user.role_label}`);
}
$("#connectButton").addEventListener("click", async () => {
  const username = $("#adminUsername").value.trim();
  const password = $("#adminPassword").value;
  try {
    if (username || password) {
      const response = await fetch("/api/auth/login", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
      adminToken = data.access_token;
      sessionStorage.setItem(TOKEN_KEY, adminToken);
      $("#adminPassword").value = "";
    }
    await connect();
  } catch (error) {
    adminToken = "";
    setMessage(authMessage, error.message, true);
  }
});
$("#disconnectButton").addEventListener("click", async () => {
  try {
    await fetch("/api/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${adminToken}` }, credentials: "same-origin" });
  } catch { /* Clear the local token even if the network is unavailable. */ }
  adminToken = "";
  sessionStorage.removeItem(TOKEN_KEY);
  $("#workspace").classList.add("hidden");
  $("#authPanel").classList.remove("hidden");
  setMessage(authMessage, "Сеанс завершён.");
});
$(".admin-tabs").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-tab]");
  if (!button) return;
  document.querySelectorAll(".admin-tabs button").forEach((item) => item.classList.toggle("active", item === button));
  ["newsForm", "catalogForm", "releaseForm", "versionsForm"].forEach((id) => $("#" + id).classList.toggle("hidden", id !== button.dataset.tab));
  formMessage.textContent = "";
});
$("#newsForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try { await api("news", { title: escapeText($("#newsTitle").value), summary: escapeText($("#newsSummary").value), body: escapeText($("#newsBody").value) }); event.target.reset(); setMessage(formMessage, "Новость опубликована."); }
  catch (error) { setMessage(formMessage, error.message, true); }
});
$("#catalogForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try { await api("catalog", { title: escapeText($("#itemTitle").value), kind: $("#itemKind").value, description: escapeText($("#itemDescription").value), minecraft_version: escapeText($("#itemVersion").value), loader: escapeText($("#itemLoader").value), download_url: escapeText($("#itemUrl").value) }); event.target.reset(); setMessage(formMessage, "Материал добавлен в библиотеку."); }
  catch (error) { setMessage(formMessage, error.message, true); }
});
$("#releaseForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try { await api("releases", { version: escapeText($("#releaseVersionInput").value), notes: escapeText($("#releaseNotesInput").value), file_url: escapeText($("#releaseUrlInput").value), file_size: escapeText($("#releaseSizeInput").value), sha256: escapeText($("#releaseShaInput").value), platform: "Android" }); event.target.reset(); setMessage(formMessage, "Релиз опубликован."); }
  catch (error) { setMessage(formMessage, error.message, true); }
});
$("#versionsForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try { await api("versions", { minecraft_version: escapeText($("#gameVersion").value), loader: escapeText($("#gameLoader").value), status: $("#gameStatus").value, notes: escapeText($("#gameNotes").value) }); event.target.reset(); $("#gameLoader").value = "Vanilla"; setMessage(formMessage, "Версия Minecraft опубликована."); }
  catch (error) { setMessage(formMessage, error.message, true); }
});
connect().catch((error) => setMessage(authMessage, error.message, true));
