# Moon Launcher Website — Layero

Официальный сайт Moon Launcher и Moon Account. Production-хостинг: **Layero**.

- `public/` — статические страницы сайта, аккаунта, каталога и админ-панели.
- `server/` — Node.js HTTP-сервер Layero, API dispatcher и PostgreSQL adapter.
- `functions/` — существующие API route handlers Moon Account, Moon Catalog, admin и Yggdrasil; Layero server вызывает их напрямую.
- `server/schema.sql` — идемпотентная PostgreSQL-схема, создаваемая при запуске.
- `migrations/` — исторические миграции прежнего хостинга; production использует PostgreSQL-схему из `server/schema.sql`.

## Layero deployment

Layero runs this project as a Node.js 22 web application. The same process serves `public/` and routes `/api/*` to the existing server handlers.

Required:
1. Connect a PostgreSQL database to this Layero project in the Layero dashboard.
2. Layero then injects `LAYERO_DATABASE_URL` into the running application.
3. Connect the GitHub repository `NaLunedeveloper/Moon-launcher-website` (branch `main`) to Layero. Each push triggers a deployment.
4. The first server start creates missing Moon Account, sessions, catalog, news, release and Yggdrasil tables with `CREATE TABLE IF NOT EXISTS`. Existing rows and tables are not dropped.
5. Check `https://moon-launcher-website-main.layero.app/api/health`. It must report `database: "connected"`.

The server starts even if the database has not yet been connected, so the static site remains available. In that case the health route reports `database: "not_configured"` and account APIs return a service-unavailable response. Do not expect login to work until the Layero PostgreSQL database is connected.

## Moon Account

- Password hashing, session-token hashing, role checks and the API handlers remain in the existing `functions/` modules.
- Browser sessions use Secure, HttpOnly, SameSite=Strict cookies.
- Android can use the existing Bearer token flow.
- Registration, login, logout and `/api/auth/me` are routed on Layero.
- Never put `LAYERO_DATABASE_URL`, owner bootstrap secrets or passwords in GitHub files or frontend JavaScript.

## Catalog storage

Public catalog reads and HTTPS project-link publishing work through the database. Direct binary uploads remain disabled until a file-storage service is connected and configured; the API does not pretend an upload succeeded.

## Local development

```bash
npm install
LAYERO_DATABASE_URL='postgresql://…' npm start
```

Without a database URL the site still serves static files, while authenticated endpoints return a clear service-unavailable response.

## Health check

`GET /api/health` reports whether PostgreSQL is configured, reachable and initialized.
