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
  return ({
    mod: "МОД", resource_pack: "РЕСУРСПАК", resourcepack: "РЕСУРСПАК",
    shader: "ШЕЙДЕР", shaderpack: "ШЕЙДЕР", modpack: "СБОРКА",
    build: "СБОРКА", layout: "РАСКЛАДКА", skin: "СКИН", tool: "ИНСТРУМЕНТ"
  })[kind] || "МАТЕРИАЛ";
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
      const tags = [item.minecraft_version || item.minecraft_versions, item.loader, item.source_launcher].filter(Boolean).map((tag) => `<span>${escapeHtml(tag)}</span>`).join("");
      const type = item.kind || item.type || item.category;
      const author = item.author || item.author_name || "";
      const badge = item.author_verified
        ? `<button class="catalog-role-badge" type="button" aria-expanded="false" title="Официальная роль Moon Account">${escapeHtml(item.author_badge || "✓")} <span>✓</span></button><span class="catalog-role-details hidden">${escapeHtml(item.author_role_label || "Официальный профиль")}: ${escapeHtml(item.author_role_description || "Роль подтверждена сервером Moon Account.")}</span>`
        : "";
      return `<article class="catalog-card">
        <span class="card-kicker"><i></i> ${escapeHtml(kindLabel(type))}</span>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.description || "Описание скоро появится.")}</p>
        <div class="catalog-meta">${tags || "<span>Minecraft</span>"}</div>
        ${author ? `<div class="catalog-author">Автор: <a class="catalog-author-link" href="/account/?user=${encodeURIComponent(author)}"><strong>${escapeHtml(author)}</strong></a> ${badge}</div>` : ""}
        ${download ? `<a class="catalog-link" href="${escapeHtml(download)}" target="_blank" rel="noopener noreferrer">Открыть материал ↗</a>` : ""}
      </article>`;
    }).join("");
    $(".catalog-role-badge", list).forEach((button) => {
      button.addEventListener("click", () => {
        const details = button.nextElementSibling;
        const opening = details?.classList.contains("hidden");
        if (details) details.classList.toggle("hidden", !opening);
        button.setAttribute("aria-expanded", String(Boolean(opening)));
      });
    });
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

function normalizeGithubRelease(release) {
  const assets = (Array.isArray(release.assets) ? release.assets : [])
    .filter((asset) => safeUrl(asset.browser_download_url));
  const apkAssets = assets.filter((asset) => String(asset.name || "").toLowerCase().endsWith(".apk"));
  const preferred = apkAssets.find((asset) => /arm64-v8a/i.test(asset.name))
    || apkAssets.find((asset) => /universal/i.test(asset.name))
    || apkAssets[0]
    || null;
  return {
    id: release.id,
    version: release.tag_name || release.name || "Unknown",
    title: release.name || release.tag_name || "Moon Launcher",
    notes: release.body || "",
    published_at: release.published_at || release.created_at,
    prerelease: Boolean(release.prerelease),
    draft: Boolean(release.draft),
    html_url: safeUrl(release.html_url),
    assets,
    apk_assets: apkAssets,
    primary_asset: preferred
  };
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return "Файл";
  return value >= 1024 * 1024
    ? `${(value / (1024 * 1024)).toFixed(1)} МБ`
    : `${Math.round(value / 1024)} КБ`;
}

function renderReleaseHistory(releases) {
  const target = $("#releaseHistoryList");
  if (!target) return;
  if (!releases.length) {
    showEmpty(target, "Выпусков пока нет", "Опубликованные GitHub Releases Moon Launcher автоматически появятся здесь.");
    return;
  }
  target.innerHTML = releases.map((release) => {
    const tag = escapeHtml(release.version);
    const date = escapeHtml(dateLabel(release.published_at));
    const badge = release.prerelease
      ? '<span class="release-badge alpha">ALPHA / TEST</span>'
      : '<span class="release-badge stable">STABLE</span>';
    const files = release.assets.map((asset) => {
      const url = safeUrl(asset.browser_download_url);
      if (!url) return "";
      const apk = String(asset.name || "").toLowerCase().endsWith(".apk");
      return `<a class="release-asset-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><span>${apk ? "↓" : "↗"}</span><span>${escapeHtml(asset.name)}</span><b>${escapeHtml(formatBytes(asset.size))}</b></a>`;
    }).join("");
    const notes = String(release.notes || "").trim();
    const shortNotes = notes.length > 420 ? notes.slice(0, 420) + "…" : notes;
    return `<article class="release-history-card">
      <div class="release-history-card-head">
        <div><span class="release-history-tag">${tag}</span><h3>${escapeHtml(release.title)}</h3></div>
        <div class="release-history-side">${badge}<time>${date}</time></div>
      </div>
      ${shortNotes ? `<p>${escapeHtml(shortNotes)}</p>` : '<p>Обновление Moon Launcher.</p>'}
      <div class="release-assets">${files || '<span class="release-no-assets">Файлы к этому выпуску не приложены.</span>'}</div>
      ${release.html_url ? `<a class="release-notes-link" href="${escapeHtml(release.html_url)}" target="_blank" rel="noopener noreferrer">Открыть выпуск на GitHub ↗</a>` : ""}
    </article>`;
  }).join("");
}

async function fetchGithubReleasesDirect() {
  const allReleases = [];
  const seen = new Set();
  let page = 1;
  while (true) {
    const url = new URL("https://api.github.com/repos/NaLunedeveloper/Moon-Launcher/releases");
    url.searchParams.set("per_page", "100");
    url.searchParams.set("page", String(page));
    const response = await fetch(url, {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store"
    });
    if (!response.ok) throw new Error(`GitHub Releases HTTP ${response.status} (page ${page})`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("GitHub Releases returned an invalid response");
    for (const release of data) {
      const identity = release.id ?? release.tag_name;
      if (identity == null || seen.has(identity)) continue;
      seen.add(identity);
      allReleases.push(release);
    }
    if (data.length < 100) break;
    page += 1;
  }
  return allReleases;
}

async function fetchGithubReleases() {
  // The Layero server performs complete, paginated GitHub sync and caches the result.
  try {
    const response = await fetch("/api/github/releases", {
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(data.releases)) {
      throw new Error(data.message || `Moon GitHub Releases API HTTP ${response.status}`);
    }
    return data.releases.map(normalizeGithubRelease);
  } catch (layeroError) {
    // Keep a direct public GitHub fallback if the Layero proxy is temporarily unavailable.
    return (await fetchGithubReleasesDirect()).map(normalizeGithubRelease);
  }
}

async function loadRelease() {
  const status = $("#releaseStatus span");
  const version = $("#releaseVersion");
  const notes = $("#releaseNotes");
  const details = $("#releaseDetails");
  const button = $("#downloadButton");
  try {
    let releases;
    try {
      releases = await fetchGithubReleases();
    } catch (githubError) {
      const legacy = await getJson("/releases");
      const items = Array.isArray(legacy.items) ? legacy.items : [];
      releases = items.filter((item) => safeUrl(item.file_url)).map((item) => ({
        version: item.version,
        title: `Moon Launcher ${item.version}`,
        notes: item.notes || "",
        published_at: item.published_at,
        prerelease: /alpha|beta|rc/i.test(item.version || ""),
        html_url: "",
        assets: [{
          name: item.file_name || `MoonLauncher-${item.version}.apk`,
          browser_download_url: item.file_url,
          size: item.file_size
        }],
        primary_asset: {
          name: item.file_name || `MoonLauncher-${item.version}.apk`,
          browser_download_url: item.file_url,
          size: item.file_size
        }
      }));
      if (!releases.length) throw githubError;
    }

    releases.sort((a, b) => new Date(b.published_at || 0) - new Date(a.published_at || 0));
    renderReleaseHistory(releases);
    // The top download card always selects the newest release that actually contains an APK.
    const latest = releases.find((release) => safeUrl(release.primary_asset?.browser_download_url));
    if (!latest) {
      status.textContent = `Найдено выпусков: ${releases.length} · APK пока не приложен`;
      version.textContent = "Moon Launcher";
      notes.textContent = "Все опубликованные версии GitHub отображаются ниже. Ссылка на установку появится, когда к выпуску будет приложен APK.";
      button.classList.add("disabled");
      button.setAttribute("aria-disabled", "true");
      button.removeAttribute("href");
      return;
    }
    const selected = latest.primary_asset;
    status.textContent = `Доступна версия ${latest.version} · найдено выпусков: ${releases.length}`;
    version.textContent = latest.title || `Moon Launcher ${latest.version}`;
    notes.textContent = latest.notes || "Открой список изменений этого выпуска.";
    details.innerHTML = `<span>Платформа<b>Android · ARM64</b></span><span>Файл<b>${escapeHtml(formatBytes(selected.size))}</b></span>`;
    button.href = safeUrl(selected.browser_download_url);
    button.target = "_blank";
    button.rel = "noopener noreferrer";
    button.removeAttribute("aria-disabled");
    button.classList.remove("disabled");
    button.innerHTML = `Скачать APK <span>↓</span>`;
  } catch (error) {
    status.textContent = "Не удалось получить список GitHub Releases";
    const target = $("#releaseHistoryList");
    if (target) showEmpty(target, "История выпусков недоступна", "Проверь подключение к GitHub и обнови страницу.");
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
