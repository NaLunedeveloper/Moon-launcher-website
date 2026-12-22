const $ = (selector) => document.querySelector(selector);
const TOKEN_KEY = "moonAccessToken";
const statusEl = $("#accountStatus");
const setStatus = (message, error = false) => {
  statusEl.textContent = message;
  statusEl.dataset.error = error ? "true" : "false";
  statusEl.setAttribute("aria-invalid", String(error));
};
const token = () => sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || "";
const storeToken = (value) => {
  sessionStorage.setItem(TOKEN_KEY, value);
  localStorage.setItem(TOKEN_KEY, value);
};
const clearToken = () => {
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_KEY);
};
const headers = () => token() ? { Authorization: `Bearer ${token()}` } : {};

function initViewportLayout() {
  const update = () => {
    const viewport = window.visualViewport;
    const availableHeight = viewport?.height || window.innerHeight;
    const referenceHeight = Math.max(window.screen?.height || 0, window.innerHeight);
    const keyboardOpen = referenceHeight - availableHeight > 115;
    document.body.classList.toggle("keyboard-open", keyboardOpen);
  };
  const revealFocusedField = (target) => {
    if (!(target instanceof HTMLElement) || !target.matches("input, textarea, select")) return;
    window.setTimeout(() => {
      target.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    }, 140);
    window.setTimeout(() => {
      target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    }, 380);
  };
  document.addEventListener("focusin", (event) => revealFocusedField(event.target), true);
  window.visualViewport?.addEventListener("resize", update, { passive: true });
  window.visualViewport?.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update, { passive: true });
  document.addEventListener("focusout", () => window.setTimeout(update, 100), true);
  update();
}

function setMode(mode) {
  const register = mode === "register";
  $("#loginForm").classList.toggle("hidden", register);
  $("#registerForm").classList.toggle("hidden", !register);
  document.querySelectorAll(".admin-tabs button").forEach((button) => button.classList.toggle("active", button.dataset.mode === mode));
}

document.querySelector(".admin-tabs").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-mode]");
  if (button) setMode(button.dataset.mode);
});

async function request(path, body) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...headers() },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
  return data;
}

function renderRoleBadge(user) {
  const slot = $("#profileBadgeSlot");
  const role = user.role || "user";
  const official = Boolean(user.verification_badge || user.verified) && role !== "user";
  slot.replaceChildren();
  $("#roleDetails").classList.add("hidden");
  if (!official) return;
  const badge = document.createElement("button");
  badge.type = "button";
  badge.className = "moon-role-badge";
  badge.innerHTML = '<span class="check" aria-hidden="true">✓</span>';
  const badgeLabel = String(user.role_badge_label || role.toUpperCase()).replace(/[^A-Z0-9_-]/gi, "").slice(0, 12);
  badge.append(document.createTextNode(" " + badgeLabel));
  badge.setAttribute("aria-label", "Официальная роль Moon Account: " + (user.role_label || role));
  badge.addEventListener("click", () => {
    const details = $("#roleDetails");
    const opening = details.classList.contains("hidden");
    details.classList.toggle("hidden", !opening);
    if (opening) details.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  slot.append(badge);
  $("#roleDetailsTitle").textContent = "✓ " + (user.role_label || "Официальный статус");
  $("#roleDetailsDescription").textContent = user.role_description || "Официальная роль подтверждена сервером Moon Account.";
  const permissions = user.permissions || {};
  const granted = [];
  if (permissions.admin_console) granted.push("доступ к консоли");
  if (permissions.moderate_catalog) granted.push("модерация каталога");
  if (permissions.manage_site) granted.push("управление сайтом");
  if (permissions.manage_roles) granted.push("управление ролями");
  if (permissions.developer_tools) granted.push("инструменты разработки");
  $("#roleDetailsPermissions").textContent = granted.length
    ? "Права: " + granted.join(" · ")
    : "Публичный официальный статус без административных прав.";
}

function renderProfile(user) {
  $("#accountForms").classList.add("hidden");
  $("#accountProfile").classList.remove("hidden");
  $("#profileName").textContent = user.username;
  renderRoleBadge(user);
  $("#profileRole").textContent = user.creator_badge
    ? "Владелец · подтверждённый Minecraft NaLune"
    : (user.role_label || "Пользователь");
  const minecraftLines = [];
  if (user.minecraft_username) {
    minecraftLines.push(user.minecraft_verified
      ? `Microsoft Minecraft: ${user.minecraft_username} · подтверждён`
      : `Minecraft: ${user.minecraft_username} · не подтверждён`);
  }
  if (user.offline_minecraft_username) {
    minecraftLines.push(`Офлайн-профиль: ${user.offline_minecraft_username} · без проверки Microsoft`);
  }
  $("#profileMinecraft").textContent = minecraftLines.length
    ? minecraftLines.join(" · ")
    : "Minecraft: не привязан (можно привязать офлайн-профиль или Microsoft отдельно)";
  $("#profileSince").textContent = user.created_at ? `Регистрация: ${new Date(user.created_at).toLocaleDateString("ru-RU")}` : "";
  const publicMode = Boolean(user.public_profile);
  $("#profileMinecraft").classList.toggle("hidden", publicMode);
  $("#adminLink").classList.toggle("hidden", publicMode || !user.permissions?.admin_console);
  $("#logoutButton").classList.toggle("hidden", publicMode);
  setStatus(publicMode ? "Публичный профиль Moon Account." : "Сеанс активен.");
}

async function loadProfile() {
  try {
    const viewedUsername = new URLSearchParams(window.location.search).get("user");
    if (viewedUsername) {
      const publicResponse = await fetch("/api/profile/" + encodeURIComponent(viewedUsername), {
        headers: { Accept: "application/json" },
        credentials: "same-origin"
      });
      const publicData = await publicResponse.json().catch(() => ({}));
      if (!publicResponse.ok || !publicData.profile) {
        throw new Error(publicData.message || `Не удалось загрузить публичный профиль (HTTP ${publicResponse.status}).`);
      }
      renderProfile(publicData.profile);
      return;
    }
    const response = await fetch("/api/auth/me", { headers: headers(), credentials: "same-origin" });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      clearToken();
      const expired = new Error("Сеанс Moon Account истёк. Войди снова.");
      expired.sessionExpired = true;
      throw expired;
    }
    if (!response.ok) {
      throw new Error(data.message || `Сервер Moon Account недоступен (HTTP ${response.status}). Сохранённый вход не удалён.`);
    }
    if (!data.authenticated || !data.user) {
      const expired = new Error("Сеанс Moon Account не найден. Войди снова.");
      expired.sessionExpired = true;
      throw expired;
    }
    renderProfile(data.user);
  } catch (error) {
    if (error.sessionExpired) clearToken();
    const hasSavedSession = Boolean(token());
    $("#accountForms").classList.toggle("hidden", hasSavedSession);
    $("#accountProfile").classList.add("hidden");
    setStatus(
      error.message || (hasSavedSession
        ? "Не удалось связаться с сервером. Сохранённая сессия оставлена."
        : "Сеанс не найден."),
      true
    );
  }
}

$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  setStatus("Проверяем данные…");
  try {
    const data = await request("/api/auth/login", {
      username: $("#loginUsername").value.trim(),
      password: $("#loginPassword").value
    });
    storeToken(data.access_token);
    $("#loginPassword").value = "";
    renderProfile(data.user);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("#registerForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  setStatus("Создаём аккаунт…");
  try {
    const data = await request("/api/auth/register", {
      username: $("#registerUsername").value.trim(),
      password: $("#registerPassword").value
    });
    storeToken(data.access_token);
    $("#registerPassword").value = "";
    renderProfile(data.user);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("#logoutButton").addEventListener("click", async () => {
  try { await request("/api/auth/logout", {}); } catch { /* Local session is cleared regardless. */ }
  clearToken();
  $("#accountForms").classList.remove("hidden");
  $("#accountProfile").classList.add("hidden");
  setStatus("Ты вышел из аккаунта.");
});

initViewportLayout();
loadProfile();
