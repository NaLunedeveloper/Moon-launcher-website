import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Readable } from "node:stream";
import { connectLayeroDatabase } from "./db.js";
import { createPostgresCatalogStorage } from "./catalog-storage.js";

const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const PUBLIC_ROOT = resolve(ROOT, "public");
const PORT = Number.parseInt(process.env.PORT || "3000", 10);
const HOST = "0.0.0.0";

const { db, error: databaseError } = await connectLayeroDatabase(
  process.env.LAYERO_DATABASE_URL || process.env.DATABASE_URL || ""
);

const env = {
  ...process.env,
  DB: db,
  CATALOG_FILES: createPostgresCatalogStorage(db)
};

if (!process.env.LAYERO_DATABASE_URL && !process.env.DATABASE_URL) {
  console.warn("[moon] PostgreSQL is not connected. Static pages will be served; account APIs will return 503.");
} else if (databaseError) {
  console.error("[moon] PostgreSQL initialization failed:", databaseError.message);
} else {
  console.info("[moon] Layero PostgreSQL connected; Moon schema is ready.");
}

const ROUTES = new Map([
  ["/api/health", "functions/api/health.js"],
  ["/api/news", "functions/api/news.js"],
  ["/api/releases", "functions/api/releases.js"],
  ["/api/versions", "functions/api/versions.js"],
  ["/api/announcements", "functions/api/announcements.js"],
  ["/api/github/releases", "server/github-releases.js"],
  ["/api/catalog", "functions/api/catalog.js"],
  ["/api/admin/news", "functions/api/admin/news.js"],
  ["/api/admin/catalog", "functions/api/admin/catalog.js"],
  ["/api/admin/releases", "functions/api/admin/releases.js"],
  ["/api/admin/versions", "functions/api/admin/versions.js"],
  ["/api/admin/console", "functions/api/admin/console.js"],
  ["/api/auth/login", "functions/api/auth/login.js"],
  ["/api/auth/register", "functions/api/auth/register.js"],
  ["/api/auth/logout", "functions/api/auth/logout.js"],
  ["/api/auth/me", "functions/api/auth/me.js"],
  ["/api/auth/link-minecraft", "functions/api/auth/link-minecraft.js"],
  ["/api/auth/link-offline-minecraft", "functions/api/auth/link-offline-minecraft.js"]
]);

const middlewareUrl = pathToFileURL(resolve(ROOT, "functions/_middleware.js"));
const middleware = await import(middlewareUrl.href);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function resolveApiModule(pathname) {
  if (ROUTES.has(pathname)) return ROUTES.get(pathname);
  if (pathname.startsWith("/api/catalog/")) return "functions/api/catalog/[[path]].js";
  if (pathname.startsWith("/api/profile/")) return "functions/api/profile/[[path]].js";
  if (pathname === "/api/yggdrasil" || pathname.startsWith("/api/yggdrasil/")) {
    return "functions/api/yggdrasil/[[path]].js";
  }
  return null;
}

async function dispatchApi(request, url) {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { "Allow": "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS", "Cache-Control": "no-store" }
    });
  }

  if (url.pathname === "/api/health" && databaseError) {
    return json({
      ok: false,
      database: "unavailable",
      service: "Moon Launcher API",
      error: "layero_database_connection_failed"
    }, 503);
  }

  const modulePath = resolveApiModule(url.pathname);
  if (!modulePath) return json({ error: "not_found", message: "API route not found." }, 404);

  try {
    const moduleUrl = pathToFileURL(resolve(ROOT, modulePath));
    const route = await import(moduleUrl.href);
    const handler = route.onRequest || route[`onRequest${request.method[0]}${request.method.slice(1).toLowerCase()}`];
    if (!handler) return json({ error: "method_not_allowed" }, 405);

    return await middleware.onRequest({
      request,
      env,
      next: async () => handler({ request, env })
    });
  } catch (error) {
    console.error("[moon] API handler error:", url.pathname, error?.stack || error);
    return json({ error: "internal_error", message: "Внутренняя ошибка сервера Moon Launcher." }, 500);
  }
}

const MIME = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".webp", "image/webp"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".ico", "image/x-icon"],
  [".txt", "text/plain; charset=utf-8"],
  [".xml", "application/xml; charset=utf-8"],
  [".woff2", "font/woff2"]
]);

function safeStaticPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const normalized = decoded.replace(/\\/g, "/");
  const file = resolve(PUBLIC_ROOT, `.${normalized}`);
  if (file !== PUBLIC_ROOT && !file.startsWith(PUBLIC_ROOT + sep)) return null;
  return file;
}

async function serveStatic(request, url, response) {
  let file = safeStaticPath(url.pathname || "/");
  if (!file) return json({ error: "invalid_path" }, 400);

  try {
    let info = await stat(file);
    if (info.isDirectory()) {
      file = resolve(file, "index.html");
      info = await stat(file);
    }
    if (!info.isFile()) throw new Error("not_file");

    const body = await readFile(file);
    const extension = extname(file).toLowerCase();
    const isHtmlOrCode = [".html", ".js", ".css"].includes(extension);
    response.writeHead(200, {
      "Content-Type": MIME.get(extension) || "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": isHtmlOrCode ? "no-cache" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
    });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch {
    try {
      const body = await readFile(resolve(PUBLIC_ROOT, "404.html"));
      response.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
      response.end(body);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
    }
  }
}

async function handle(request, response) {
  const forwardedProto = String(request.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
  const host = request.headers["x-forwarded-host"] || request.headers.host || "localhost";
  const url = new URL(request.url || "/", `${forwardedProto}://${host}`);

  if (url.pathname.startsWith("/api/")) {
    const headers = new Headers();
    for (const [name, raw] of Object.entries(request.headers)) {
      if (raw === undefined) continue;
      headers.set(name, Array.isArray(raw) ? raw.join(", ") : String(raw));
    }

    const init = { method: request.method, headers };
    if (!["GET", "HEAD"].includes(request.method)) {
      init.body = Readable.toWeb(request);
      init.duplex = "half";
    }

    try {
      const webRequest = new Request(url, init);
      const webResponse = await dispatchApi(webRequest, url);
      const body = Buffer.from(await webResponse.arrayBuffer());
      const outHeaders = {};
      webResponse.headers.forEach((value, name) => { outHeaders[name] = value; });
      const setCookies = webResponse.headers.getSetCookie?.();
      if (setCookies?.length) outHeaders["Set-Cookie"] = setCookies;
      response.writeHead(webResponse.status, outHeaders);
      response.end(request.method === "HEAD" ? undefined : body);
    } catch (error) {
      console.error("[moon] Request adapter error:", url.pathname, error?.stack || error);
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify({ error: "request_failed", message: "Не удалось обработать запрос." }));
    }
    return;
  }

  if (!["GET", "HEAD"].includes(request.method)) {
    response.writeHead(405, { "Allow": "GET, HEAD" });
    response.end("Method not allowed");
    return;
  }
  await serveStatic(request, url, response);
}

const server = createServer((request, response) => {
  handle(request, response).catch((error) => {
    console.error("[moon] Unhandled server error:", error?.stack || error);
    if (!response.headersSent) response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Internal server error");
  });
});

server.listen(PORT, HOST, () => {
  console.info(`[moon] Layero server listening on ${HOST}:${PORT}`);
});
