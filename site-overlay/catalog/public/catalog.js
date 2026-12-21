const $ = (selector) => document.querySelector(selector);
const state = { category: "", query: "", items: [], importFile: null, importSource: "auto", detectedSource: "moon", uploadEnabled: null };
const token = () => sessionStorage.getItem("moonAccessToken") || "";
const headers = () => token() ? { Authorization: "Bearer " + token() } : {};
const categoryNames = {
  builds: "Сборки", "resource-packs": "Ресурс-паки", shaders: "Шейдеры",
  mods: "Моды", modpacks: "Модпаки", layouts: "Раскладки",
  skins: "Скины", customization: "Кастомизация", other: "Другое"
};
const sourceNames = { auto: "Автоопределение", zalith2: "Zalith Launcher 2", fcl: "FCL", cryogenic: "Cryogenic Launcher", moon: "Moon" };
const humanSize = (value) => value < 1024 * 1024 ? Math.round(value / 1024) + " КБ" : (value / 1024 / 1024).toFixed(1) + " МБ";
const safeText = (tag, text, className) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text || "";
  return node;
};

async function loadCatalog() {
  $("#catalogStatus").textContent = "Загружаем каталог…";
  const params = new URLSearchParams();
  if (state.category) params.set("category", state.category);
  if (state.query) params.set("q", state.query);
  try {
    const response = await fetch("/api/catalog?" + params.toString());
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || "Ошибка каталога");
    state.items = data.items || [];
    state.uploadEnabled = data.upload_enabled === true;
    ["#publishButton", "#importPublishButton"].forEach((selector) => {
      const button = $(selector);
      if (button) button.disabled = !state.uploadEnabled;
    });
    if (!state.uploadEnabled) {
      $("#publishStatus").textContent = "Публикация пока отключена: файловое хранилище Moon Catalog ещё не подключено.";
      $("#importStatus").textContent = "Импортировать и подготовить пресет можно, но публикация станет доступна после подключения хранилища.";
    }
    renderItems();
    $("#catalogStatus").textContent = state.items.length ? "" : "Пока нет опубликованных материалов в этой категории.";
  } catch (error) {
    $("#catalogStatus").textContent = error.message || "Не удалось загрузить каталог.";
  }
}

function renderItems() {
  const grid = $("#catalogGrid");
  grid.replaceChildren();
  state.items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "catalog-card";
    card.append(safeText("span", categoryNames[item.category] || item.category, "catalog-tag"));
    card.append(safeText("h3", item.title, "catalog-title"));
    card.append(safeText("p", item.description || "Без описания", "catalog-description"));
    const meta = [item.minecraft_versions || "Версии не указаны", sourceNames[item.source_launcher] || item.source_launcher, humanSize(item.file_size), "Загрузок: " + (item.downloads || 0)];
    card.append(safeText("div", meta.join(" · "), "catalog-meta"));
    const link = safeText("a", "Скачать", "catalog-download");
    link.href = "/api/catalog/download?id=" + encodeURIComponent(item.id);
    card.append(link);
    grid.append(card);
  });
}

async function requireAccount() {
  try {
    const response = await fetch("/api/auth/me", {
      headers: headers(),
      credentials: "same-origin",
      cache: "no-store"
    });
    const data = await response.json();
    if (response.ok && data.authenticated && data.user) return true;
  } catch {
    // The HttpOnly Moon session cookie is the fallback when sessionStorage is empty.
  }
  location.href = "/account/?return=" + encodeURIComponent("/catalog/");
  return false;
}

$("#catalogSearch").addEventListener("input", (event) => {
  state.query = event.target.value.trim();
  clearTimeout(window.__moonCatalogSearchTimer);
  window.__moonCatalogSearchTimer = setTimeout(loadCatalog, 250);
});
$("#catalogCategories").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-category]");
  if (!button) return;
  state.category = button.dataset.category;
  document.querySelectorAll("[data-category]").forEach((item) => item.classList.toggle("active", item === button));
  loadCatalog();
});

$("#publishButton").addEventListener("click", async () => {
  if (!(await requireAccount())) return;
  const file = $("#publishFile").files[0];
  if (!file) { $("#publishStatus").textContent = "Выбери файл."; return; }
  const form = new FormData();
  form.set("title", $("#publishTitle").value.trim());
  form.set("description", $("#publishDescription").value.trim());
  form.set("category", $("#publishCategory").value);
  form.set("minecraft_versions", $("#publishVersions").value.trim());
  form.set("source_launcher", $("#publishSource").value);
  form.set("file", file, file.name);
  $("#publishButton").disabled = true;
  $("#publishStatus").textContent = "Загружаем и проверяем файл…";
  try {
    const response = await fetch("/api/catalog/publish", {
      method: "POST",
      headers: headers(),
      credentials: "same-origin",
      body: form
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.message || "Не удалось отправить материал.");
    $("#publishStatus").textContent = data.message;
    $("#publishTitle").value = "";
    $("#publishDescription").value = "";
    $("#publishFile").value = "";
  } catch (error) {
    $("#publishStatus").textContent = error.message || "Ошибка загрузки.";
  } finally {
    $("#publishButton").disabled = state.uploadEnabled === false;
  }
});

$("#importSource").addEventListener("change", (event) => { state.importSource = event.target.value; state.detectedSource = event.target.value === "auto" ? "moon" : event.target.value; });
$("#importFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  state.importFile = null;
  if (!file) return;
  $("#importStatus").textContent = "Читаем файл импорта…";
  try {
    let candidate = null;
    if (/\.json$/i.test(file.name)) {
      candidate = JSON.parse(await file.text());
    } else if (/\.zip$/i.test(file.name)) {
      candidate = await readZipJson(file);
    } else {
      throw new Error("Пока поддерживается импорт JSON и ZIP с JSON-конфигурацией. Остальные пакеты можно загрузить как файлы каталога.");
    }
    const source = detectSource(candidate, state.importSource);
    state.detectedSource = source;
    const wrapped = {
      format: "moon.preset-envelope.v1",
      source_launcher: source,
      original_file: file.name,
      imported_at: new Date().toISOString(),
      payload: candidate
    };
    const blob = new Blob([JSON.stringify(wrapped, null, 2)], { type: "application/json" });
    state.importFile = new File([blob], file.name.replace(/\.(zip|json)$/i, "") + ".moon-preset.json", { type: "application/json" });
    $("#importStatus").textContent = "Найден конфигурационный JSON. Источник: " + (sourceNames[source] || source) + ". Файл подготовлен как Moon preset; оригинальные данные сохранены.";
  } catch (error) {
    $("#importStatus").textContent = error.message || "Не удалось распознать пресет.";
  }
});

function detectSource(data, selected) {
  if (selected !== "auto") return selected;
  const text = JSON.stringify(data).toLowerCase();
  if (text.includes("cryogenic")) return "cryogenic";
  if (text.includes("foldcraft") || text.includes("fclplugin")) return "fcl";
  if (text.includes("zalith") || text.includes("control_layout")) return "zalith2";
  return "moon";
}

async function readZipJson(file) {
  if (file.size > 100 * 1024 * 1024) throw new Error("Архив слишком большой (максимум 100 МБ).");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Повреждённый ZIP: не найден центральный каталог.");
  const entries = view.getUint16(eocd + 10, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  let cursor = centralOffset;
  let inflatedTotal = 0;
  for (let i = 0; i < entries; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = new TextDecoder().decode(bytes.slice(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    if (name.startsWith("/") || name.split(/[\\/]/).includes("..")) throw new Error("В архиве обнаружен небезопасный путь.");
    if (!/\.json$/i.test(name) || name.endsWith("/")) continue;
    if (uncompressedSize > 8 * 1024 * 1024 || inflatedTotal + uncompressedSize > 16 * 1024 * 1024) {
      throw new Error("JSON-конфигурация в архиве превышает безопасный лимит.");
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.slice(dataStart, dataStart + compressedSize);
    let unpacked;
    if (method === 0) unpacked = compressed;
    else if (method === 8 && typeof DecompressionStream !== "undefined") {
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      unpacked = new Uint8Array(await new Response(stream).arrayBuffer());
    } else continue;
    inflatedTotal += unpacked.byteLength;
    if (unpacked.byteLength > 8 * 1024 * 1024) throw new Error("JSON-файл в архиве слишком большой.");
    try {
      const parsed = JSON.parse(new TextDecoder().decode(unpacked));
      if (parsed && typeof parsed === "object") return parsed;
    } catch { /* Continue to the next JSON file in the archive. */ }
  }
  throw new Error("В ZIP не найден поддерживаемый JSON-пресет.");
}

$("#importPublishButton").addEventListener("click", async () => {
  if (!(await requireAccount())) return;
  if (!state.importFile) { $("#importStatus").textContent = "Сначала выбери и распознай JSON/ZIP-пресет."; return; }
  const form = new FormData();
  form.set("title", ($("#importTitle").value || state.importFile.name).trim());
  form.set("description", "Импортировано из " + (sourceNames[state.detectedSource] || state.detectedSource) + ". Исходная конфигурация сохранена в контейнере Moon.");
  form.set("category", $("#importCategory").value);
  form.set("source_launcher", state.detectedSource);
  form.set("file", state.importFile, state.importFile.name);
  $("#importPublishButton").disabled = true;
  try {
    const response = await fetch("/api/catalog/publish", {
      method: "POST",
      headers: headers(),
      credentials: "same-origin",
      body: form
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.message || "Не удалось отправить пресет.");
    $("#importStatus").textContent = data.message;
  } catch (error) {
    $("#importStatus").textContent = error.message || "Ошибка публикации пресета.";
  } finally {
    $("#importPublishButton").disabled = state.uploadEnabled === false;
  }
});


async function loadMyUploads() {
  const panel = $("#myUploadsPanel");
  try {
    const response = await fetch("/api/catalog/my", {
      headers: headers(),
      credentials: "same-origin",
      cache: "no-store"
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || "Не удалось загрузить публикации.");
    const grid = $("#myUploadGrid");
    grid.replaceChildren();
    const labels = { pending: "На проверке", published: "Опубликовано", rejected: "Отклонено" };
    (data.items || []).forEach((item) => {
      const card = document.createElement("article");
      card.className = "catalog-card";
      card.append(safeText("span", labels[item.status] || item.status, "catalog-tag"));
      card.append(safeText("h3", item.title, "catalog-title"));
      card.append(safeText("p", item.review_note || item.description || "Без описания", "catalog-description"));
      card.append(safeText("div", (categoryNames[item.category] || item.category) + " · " + humanSize(item.file_size), "catalog-meta"));
      grid.append(card);
    });
    $("#myUploadStatus").textContent = (data.items || []).length ? "" : "Ты ещё ничего не публиковал.";
  } catch (error) {
    $("#myUploadStatus").textContent = error.message || "Не удалось загрузить публикации.";
  }
}

async function loadModerationQueue() {
  try {
    const me = await fetch("/api/auth/me", {
      headers: headers(),
      credentials: "same-origin",
      cache: "no-store"
    });
    const profile = await me.json();
    if (!profile.authenticated || !profile.user?.permissions?.admin_console) return;
    $("#moderationPanel").hidden = false;
    const response = await fetch("/api/catalog/queue", {
      headers: headers(),
      credentials: "same-origin",
      cache: "no-store"
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || "Не удалось загрузить очередь.");
    const root = $("#moderationQueue");
    root.replaceChildren();
    (data.items || []).forEach((item) => {
      const card = document.createElement("article");
      card.className = "catalog-card";
      card.append(safeText("h3", item.title, "catalog-title"));
      card.append(safeText("p", item.description || "Без описания", "catalog-description"));
      card.append(safeText("div", (categoryNames[item.category] || item.category) + " · " + item.file_name + " · " + humanSize(item.file_size), "catalog-meta"));
      const actions = document.createElement("div");
      actions.className = "chips";
      ["published", "rejected"].forEach((status) => {
        const button = safeText("button", status === "published" ? "Одобрить" : "Отклонить");
        button.dataset.reviewId = item.id;
        button.dataset.reviewStatus = status;
        actions.append(button);
      });
      card.append(actions);
      root.append(card);
    });
    $("#moderationStatus").textContent = (data.items || []).length ? "" : "Очередь пуста.";
  } catch (error) {
    $("#moderationStatus").textContent = error.message || "Не удалось загрузить очередь.";
  }
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-review-id]");
  if (!button) return;
  button.disabled = true;
  try {
    const response = await fetch("/api/catalog/review", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers() },
      credentials: "same-origin",
      body: JSON.stringify({ id: button.dataset.reviewId, status: button.dataset.reviewStatus })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || "Не удалось сохранить решение.");
    await loadModerationQueue();
    await loadCatalog();
  } catch (error) {
    $("#moderationStatus").textContent = error.message || "Ошибка модерации.";
    button.disabled = false;
  }
});

const params = new URLSearchParams(location.search);
if (params.get("action") === "import") document.body.classList.add("show-import");
loadCatalog();
loadMyUploads();
loadModerationQueue();
