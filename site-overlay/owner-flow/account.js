const $ = (selector) => document.querySelector(selector);
const TOKEN_KEY = "moonAccessToken";
const statusEl = $("#accountStatus");
const setStatus = (message, error = false) => {
  statusEl.textContent = message;
  statusEl.style.color = error ? "#ff9baf" : "#8ee2c1";
};
const token = () => sessionStorage.getItem(TOKEN_KEY) || "";
const headers = () => token() ? { Authorization: `Bearer ${token()}` } : {};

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

function renderProfile(user) {
  $("#accountForms").classList.add("hidden");
  $("#accountProfile").classList.remove("hidden");
  $("#profileName").textContent = user.username;
  $("#profileRole").textContent = user.creator_badge ? "Создатель · подтверждённый Minecraft NaLune" : (user.role_label || "Пользователь");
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
  $("#adminLink").classList.toggle("hidden", !user.permissions?.admin_console);
  setStatus("Сеанс активен.");
}

async function loadProfile() {
  try {
    const response = await fetch("/api/auth/me", { headers: headers(), credentials: "same-origin" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.authenticated || !data.user) throw new Error("Войди или зарегистрируй Moon Account.");
    renderProfile(data.user);
  } catch (error) {
    sessionStorage.removeItem(TOKEN_KEY);
    $("#accountForms").classList.remove("hidden");
    $("#accountProfile").classList.add("hidden");
    setStatus(error.message || "Сеанс не найден.");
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
    sessionStorage.setItem(TOKEN_KEY, data.access_token);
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
    sessionStorage.setItem(TOKEN_KEY, data.access_token);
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
  sessionStorage.removeItem(TOKEN_KEY);
  $("#accountForms").classList.remove("hidden");
  $("#accountProfile").classList.add("hidden");
  setStatus("Ты вышел из аккаунта.");
});

loadProfile();
