const $ = (selector) => document.querySelector(selector);
const TOKEN_KEY = "moonAccessToken";
let adminToken = sessionStorage.getItem(TOKEN_KEY) || "";
let currentUser = null;
const authMessage = $("#authMessage");
const formMessage = $("#formMessage");
const escapeText = (value) => String(value ?? "").trim();
function setMessage(element, message, error = false) {
  if (!element) return;
  element.textContent = message;
  element.style.color = error ? "#ff9baf" : "#8ee2c1";
}
async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.headers || {}),
      "Authorization": `Bearer ${adminToken}`
    }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || `HTTP ${response.status}`);
  return result;
}
async function api(path, payload) {
  return requestJson(`/api/admin/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}
function roleTitle(role) {
  return ({
    owner: "Владелец проекта",
    admin: "Администратор",
    moderator: "Модератор",
    developer: "Разработчик",
    user: "Пользователь"
  })[role] || "Пользователь";
}
function activateTab(tabId) {
  const tab = document.querySelector(`.admin-tabs button[data-tab="${tabId}"]`);
  if (!tab || tab.classList.contains("hidden")) return;
  document.querySelectorAll(".admin-tabs button").forEach((item) => item.classList.toggle("active", item === tab));
  ["newsForm", "catalogForm", "releaseForm", "versionsForm", "catalogQueuePanel"].forEach((id) => {
    const panel = document.getElementById(id);
    if (panel) panel.classList.toggle("hidden", id !== tabId);
  });
  if (tabId === "catalogQueuePanel") loadModerationQueue();
  if (formMessage) formMessage.textContent = "";
}
async function connect() {
  const candidate = adminToken || sessionStorage.getItem(TOKEN_KEY) || "";
  if (!candidate) throw new Error("Сначала войди в Moon Account.");
  const response = await fetch("/api/auth/me", {
    headers: { Authorization: `Bearer ${candidate}` },
    credentials: "same-origin"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.user) throw new Error("Сеанс истёк. Войди снова.");
  const permissions = data.user.permissions || {};
  if (!permissions.admin_console) throw new Error("У этого Moon Account нет доступа к консоли.");
  if (!permissions.manage_site && !permissions.moderate_catalog) throw new Error("Для роли не настроены действия в панели.");
  adminToken = candidate;
  currentUser = data.user;
  sessionStorage.setItem(TOKEN_KEY, candidate);
  $("#workspace").classList.remove("hidden");
  $("#authPanel").classList.add("hidden");
  $("#workspaceRole").textContent = `${data.user.username} · ${roleTitle(data.user.role)}`;
  document.querySelectorAll(".admin-tabs button").forEach((button) => {
    const scope = button.dataset.scope;
    const allowed = scope === "manage_site" ? permissions.manage_site : permissions.moderate_catalog;
    button.classList.toggle("hidden", !allowed);
  });
  setMessage(authMessage, `Доступ подтверждён: ${data.user.username} · ${roleTitle(data.user.role)}`);
  const firstAllowed = document.querySelector(".admin-tabs button:not(.hidden)");
  if (firstAllowed) activateTab(firstAllowed.dataset.tab);
}
$("#connectButton").addEventListener("click", async () => {
  const username = $("#adminUsername").value.trim();
  const password = $("#adminPassword").value;
  try {
    if (username || password) {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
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
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      credentials: "same-origin"
    });
  } catch { /* Clear the local token even if the network is unavailable. */ }
  adminToken = "";
  currentUser = null;
  sessionStorage.removeItem(TOKEN_KEY);
  $("#workspace").classList.add("hidden");
  $("#authPanel").classList.remove("hidden");
  setMessage(authMessage, "Сеанс завершён.");
});
$(".admin-tabs").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-tab]");
  if (button && !button.classList.contains("hidden")) activateTab(button.dataset.tab);
});
function createQueueCard(item) {
  const card = document.createElement("article");
  card.className = "moon-queue-item";
  const title = document.createElement("h4");
  title.textContent = item.title || "Без названия";
  card.append(title);
  const meta = document.createElement("div");
  meta.className = "moon-queue-meta";
  meta.textContent = [
    item.type || item.category || "Материал",
    item.author ? `Автор: ${item.author}` : "",
    item.minecraft_version ? `Minecraft ${item.minecraft_version}` : "",
    item.created_at ? new Date(item.created_at).toLocaleString("ru-RU") : ""
  ].filter(Boolean).join(" · ");
  card.append(meta);
  if (item.author_verified) {
    const badge = document.createElement("button");
    badge.type = "button";
    badge.className = "moon-role-mini";
    badge.textContent = "✓ " + (item.author_badge || item.author_role_label || "OFFICIAL");
    badge.title = item.author_role_label || "Официальная роль Moon Account";
    const roleInfo = document.createElement("p");
    roleInfo.className = "hidden";
    roleInfo.textContent = (item.author_role_label || "Официальный профиль") + ": " +
      (item.author_role_description || "Роль подтверждена сервером Moon Account.");
    badge.addEventListener("click", () => roleInfo.classList.toggle("hidden"));
    card.append(badge, roleInfo);
  }
  if (item.description) {
    const description = document.createElement("p");
    description.textContent = item.description;
    card.append(description);
  }
  if (item.external_link) {
    const link = document.createElement("p");
    link.textContent = "Внешняя ссылка: " + (item.file_name || "ссылка на проект");
    card.append(link);
  } else if (item.file_name) {
    const file = document.createElement("p");
    file.textContent = "Файл: " + item.file_name;
    card.append(file);
  }
  const actions = document.createElement("div");
  actions.className = "moon-queue-actions";
  const approve = document.createElement("button");
  approve.type = "button";
  approve.className = "button primary";
  approve.textContent = "✓ Одобрить";
  approve.addEventListener("click", () => moderateItem(item.id, "approved", approve, reject));
  const reject = document.createElement("button");
  reject.type = "button";
  reject.className = "button ghost";
  reject.textContent = "Отклонить";
  reject.addEventListener("click", () => moderateItem(item.id, "rejected", approve, reject));
  actions.append(approve, reject);
  card.append(actions);
  return card;
}
async function loadModerationQueue() {
  const target = $("#moderationQueue");
  target.replaceChildren();
  setMessage($("#queueMessage"), "Загружаем очередь…");
  try {
    const data = await requestJson("/api/catalog?pending=1&limit=60");
    const items = Array.isArray(data.items) ? data.items : [];
    setMessage($("#queueMessage"), `На проверке: ${items.length}`);
    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "admin-message";
      empty.textContent = "Очередь пуста. Новые пользовательские публикации появятся здесь.";
      target.append(empty);
      return;
    }
    items.forEach((item) => target.append(createQueueCard(item)));
  } catch (error) {
    setMessage($("#queueMessage"), error.message, true);
  }
}
async function moderateItem(id, status, approve, reject) {
  approve.disabled = true;
  reject.disabled = true;
  try {
    const result = await requestJson(`/api/catalog/${encodeURIComponent(id)}/moderate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });
    setMessage(formMessage, status === "approved" ? "Публикация одобрена и добавлена в каталог." : "Публикация отклонена.");
    await loadModerationQueue();
  } catch (error) {
    approve.disabled = false;
    reject.disabled = false;
    setMessage($("#queueMessage"), error.message, true);
  }
}
$("#refreshQueueButton").addEventListener("click", loadModerationQueue);

$("#newsForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("news", {
      title: escapeText($("#newsTitle").value),
      summary: escapeText($("#newsSummary").value),
      body: escapeText($("#newsBody").value)
    });
    event.target.reset();
    setMessage(formMessage, "Новость опубликована.");
  } catch (error) { setMessage(formMessage, error.message, true); }
});
$("#catalogForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("catalog", {
      title: escapeText($("#itemTitle").value),
      kind: $("#itemKind").value,
      description: escapeText($("#itemDescription").value),
      minecraft_version: escapeText($("#itemVersion").value),
      loader: escapeText($("#itemLoader").value),
      download_url: escapeText($("#itemUrl").value)
    });
    event.target.reset();
    setMessage(formMessage, "Материал добавлен в библиотеку.");
  } catch (error) { setMessage(formMessage, error.message, true); }
});
$("#releaseForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("releases", {
      version: escapeText($("#releaseVersionInput").value),
      notes: escapeText($("#releaseNotesInput").value),
      file_url: escapeText($("#releaseUrlInput").value),
      file_size: escapeText($("#releaseSizeInput").value),
      sha256: escapeText($("#releaseShaInput").value),
      platform: "Android"
    });
    event.target.reset();
    setMessage(formMessage, "Релиз опубликован.");
  } catch (error) { setMessage(formMessage, error.message, true); }
});
$("#versionsForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("versions", {
      minecraft_version: escapeText($("#gameVersion").value),
      loader: escapeText($("#gameLoader").value),
      status: $("#gameStatus").value,
      notes: escapeText($("#gameNotes").value)
    });
    event.target.reset();
    $("#gameLoader").value = "Vanilla";
    setMessage(formMessage, "Версия Minecraft опубликована.");
  } catch (error) { setMessage(formMessage, error.message, true); }
});
connect().catch((error) => setMessage(authMessage, error.message, true));
