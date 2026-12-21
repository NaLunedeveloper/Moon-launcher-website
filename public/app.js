const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { kind: "all", query: "", catalogTimer: null };
const API = "/api";
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const safeUrl = (value) => { try { const u = new URL(value, location.origin); return ["https:", "http:"].includes(u.protocol) ? u.href : ""; } catch { return ""; } };

$("#year").textContent = new Date().getFullYear();
const menu = $("#mainNav");
$("#menuToggle").addEventListener("click", () => {
  const open = menu.classList.toggle("open");
  $("#menuToggle").setAttribute("aria-expanded", String(open));
});
$$("#mainNav a").forEach((link) => link.addEventListener("click", () => {
  menu.classList.remove("open");
  $("#menuToggle").setAttribute("aria-expanded", "false");
}));
window.addEventListener("scroll", () => $(".back-top").classList.toggle("visible", window.scrollY > 500), { passive: true });

async function getJson(path) {
  const response = await fetch(`${API}${path}`, { headers: { Accept: "application/json" } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
  return data;
}
function showEmpty(target, title, description, symbol = "✧") {
  target.innerHTML = `<div class="empty-state"><span class="empty-symbol">${symbol}</span><h3>${escapeHtml(title)}</h3><p>${escapeHtml(description)}</p></div>`;
}
function dateLabel(value) {
  if (!value) return "MOON BASE";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(date);
}

async function loadHealth() {
  const label = $("#apiStatus");
  const dot = $(".footer-status i");
  try {
    const result = await getJson("/health");
    if (result.ok && result.database === "connected") {
      label.textContent = "Сервер работает";
      dot.style.background = "#73e5b3";
      dot.style.boxShadow = "0 0 10px #73e5b366";
    } else {
      label.textContent = "API доступен · база не подключена";
    }
  } catch {
    label.textContent = "Сервер временно недоступен";
  }
}

async function loadNews() {
  const list = $("#newsList");
  try {
    const data = await getJson("/news");
    if (!Array.isArray(data.items) || !data.items.length) {
      showEmpty(list, "Пока без новостей", "Когда появятся новости Moon Launcher, они будут опубликованы в этом разделе.", "◌");
      return;
    }
    list.innerHTML = data.items.map((item) => `
      <article class="news-card">
        <span class="card-kicker"><i></i> MOON BASE</span>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.summary || item.body || "Подробности скоро появятся.")}</p>
        <span class="news-date">${escapeHtml(dateLabel(item.published_at))}</span>
      </article>`).join("");
  } catch {
    showEmpty(list, "Новости пока недоступны", "Не удалось получить новости с сервера. Попробуй обновить страницу позже.", "◌");
  }
}

function kindLabel(kind) {
  return ({ mod: "МОД", resource_pack: "РЕСУРСПАК", shader: "ШЕЙДЕР", tool: "ИНСТРУМЕНТ" })[kind] || "МАТЕРИАЛ";
}
async function loadCatalog() {
  const list = $("#catalogList");
  const params = new URLSearchParams();
  if (state.kind !== "all") params.set("kind", state.kind);
  if (state.query) params.set("q", state.query);
  params.set("limit", "30");
  try {
    const data = await getJson(`/catalog?${params}`);
    const items = Array.isArray(data.items) ? data.items : [];
    $("#catalogCount").textContent = `${items.length} ${items.length === 1 ? "материал" : items.length >= 2 && items.length <= 4 ? "материала" : "материалов"}`;
    if (!items.length) {
      showEmpty(list, state.query ? "Ничего не найдено" : "Библиотека пока пуста", state.query ? "Попробуй изменить поисковый запрос или фильтр." : "Материалы появятся здесь после публикации в каталоге.");
      return;
    }
    list.innerHTML = items.map((item) => {
      const download = safeUrl(item.download_url);
      const tags = [item.minecraft_version, item.loader].filter(Boolean).map((tag) => `<span>${escapeHtml(tag)}</span>`).join("");
      return `<article class="catalog-card">
        <span class="card-kicker"><i></i> ${escapeHtml(kindLabel(item.kind))}</span>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.description || "Описание скоро появится.")}</p>
        <div class="catalog-meta">${tags || "<span>Minecraft</span>"}</div>
        ${download ? `<a class="catalog-link" href="${escapeHtml(download)}" target="_blank" rel="noopener noreferrer">Открыть материал ↗</a>` : ""}
      </article>`;
    }).join("");
  } catch {
    $("#catalogCount").textContent = "Каталог недоступен";
    showEmpty(list, "Не удалось загрузить каталог", "Проверь подключение к серверу и попробуй позже.");
  }
}

async function loadAnnouncements() {
  const banner = $("#announcementBanner");
  const message = $("#announcementText");
  if (!banner || !message) return;
  try {
    const data = await getJson("/announcements");
    const latest = Array.isArray(data.items) ? data.items[0] : null;
    if (!latest || !latest.message) return;
    message.textContent = latest.message;
    banner.classList.remove("hidden");
  } catch {
    banner.classList.add("hidden");
  }
}

async function loadRelease() {
  const status = $("#releaseStatus span");
  const version = $("#releaseVersion");
  const notes = $("#releaseNotes");
  const details = $("#releaseDetails");
  const button = $("#downloadButton");
  try {
    const data = await getJson("/releases");
    const release = data.latest;
    if (!release || !safeUrl(release.file_url)) {
      status.textContent = "Публичный APK ещё не опубликован";
      return;
    }
    status.textContent = `Доступна версия ${release.version}`;
    version.textContent = `Moon Launcher ${release.version}`;
    notes.textContent = release.notes || "Открой список изменений этого выпуска.";
    details.innerHTML = `<span>Платформа<b>${escapeHtml(release.platform || "Android")}</b></span><span>Опубликовано<b>${escapeHtml(dateLabel(release.published_at))}</b></span>`;
    button.href = safeUrl(release.file_url);
    button.target = "_blank";
    button.rel = "noopener noreferrer";
    button.removeAttribute("aria-disabled");
    button.classList.remove("disabled");
    button.innerHTML = `Скачать APK <span>↓</span>`;
  } catch {
    status.textContent = "Не удалось проверить наличие релиза";
  }
}

$$(".filter-tab").forEach((button) => button.addEventListener("click", () => {
  $$(".filter-tab").forEach((item) => item.classList.toggle("active", item === button));
  state.kind = button.dataset.kind;
  loadCatalog();
}));
$("#catalogSearch").addEventListener("input", (event) => {
  state.query = event.target.value.trim();
  clearTimeout(state.catalogTimer);
  state.catalogTimer = setTimeout(loadCatalog, 280);
});

loadHealth();
loadNews();
loadCatalog();
loadRelease();
loadAnnouncements();
