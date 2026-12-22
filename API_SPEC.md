# Moon Launcher — API Specification

Base URL: `https://moon-launcher-website.layero.app`. All responses are UTF-8 JSON. Browser sessions use an HttpOnly Secure SameSite=Strict cookie; Android clients use the returned Bearer access token and must store it with Android Keystore encryption. Passwords are never returned or logged.

## Authentication / Moon Account

### `POST /api/auth/register`

Body:
```json
{"username":"Player123","password":"a-new-password-at-least-10-chars"}
```

Username: 3–16 Latin letters, digits or underscore. Password: 10–128 characters. Response includes `access_token`, `expires_at` and safe `user` profile data. The reserved creator name `NaLune` additionally requires `owner_code`; the first successful claim creates the sole `owner` account. The code is held only as a protected Layero environment variable (`OWNER_BOOTSTRAP_TOKEN`) and is never placed in the public website or APK.

### `POST /api/auth/login`

Body:
```json
{"username":"Player123","password":"your-moon-account-password"}
```

Response includes `access_token`, `token_type: "Bearer"`, expiry, and profile. Five incorrect attempts lock the account for 15 minutes. Banned accounts cannot log in.

### `GET /api/auth/me`

Accepts the session cookie or `Authorization: Bearer <access_token>`. Returns `{ "authenticated": true, "user": { "id", "username", "role", "role_label", "permissions" } }`.

Roles:
- `user` — normal Moon Account.
- `admin` — can use the admin panel and admin console.
- `owner` — creator account `NaLune`; can additionally manage user roles.

The role is read from Layero PostgreSQL on the server for every protected request. A Minecraft Offline profile name, local setting or displayed label never grants privileges.

### `POST /api/auth/link-minecraft`

Body: `{ "minecraft_access_token": "<short-lived/current Minecraft Services access token>" }`. The server verifies this token directly with `https://api.minecraftservices.com/minecraft/profile`; client-supplied names and UUIDs are ignored. The reserved owner account `NaLune` can only link a verified Minecraft profile named `NaLune`. One Minecraft UUID can be linked to only one Moon Account. The token is used only for the verification request and is not stored or logged.

### `POST /api/auth/logout`

Revokes the current session and clears the browser cookie.

## Public API

- `GET /api/health`
- `GET /api/news`
- `GET /api/catalog?kind=mod&q=shader&limit=30`
- `GET /api/releases`
- `GET /api/versions`
- `GET /api/announcements`

## Administrative API

All `/api/admin/*` endpoints require a valid Moon Account session with role `admin` or `owner`. A shared admin token is not accepted by administrative API routes and is never embedded in the Android APK.

- `POST /api/admin/news`
- `POST /api/admin/catalog`
- `POST /api/admin/releases`
- `POST /api/admin/versions`
- `POST /api/admin/console`

Existing JSON payload shapes for news, catalog, releases and Minecraft versions are unchanged.

### `POST /api/admin/console`

Body:
```json
{"command":"/help"}
```

Supported allowlisted commands:
- `/help`
- `/whoami`
- `/status`
- `/version`
- `/users`
- `/user <username>`
- `/sessions <username>`
- `/role <username> <user|admin>` — owner only; the owner role cannot be assigned or removed here.
- `/ban <username> [reason]`
- `/unban <username>`
- `/announce <message>` — publishes a notice displayed on the main website.
- `/audit`

This is not an operating-system shell and does not execute arbitrary SQL, JavaScript or shell commands. Each role-changing, moderation or announcement action is recorded in `audit_log`.

## Account and device security

- Passwords are hashed using PBKDF2-HMAC-SHA-256 with a per-account random salt.
- Session tokens are random and only their SHA-256 hashes are stored in Layero PostgreSQL.
- Website session cookies are Secure, HttpOnly and SameSite=Strict.
- Android stores its token encrypted with an Android Keystore AES-GCM key.
- An offline Minecraft username `NaLune` does not authenticate the creator identity. The Moon Account session and server-side role are authoritative.
- Linking a Microsoft Minecraft profile to Moon Account requires a separate Microsoft/Xbox profile ownership verification. A plain username/UUID sent by the client is not sufficient proof.

## Hosting / runtime

Production runs on Layero as a Node.js 22 web application. Static files from `public/` and the existing API route modules under `functions/` are served by `server/index.js`. PostgreSQL is provided by Layero through `LAYERO_DATABASE_URL`; the schema is initialized idempotently at application startup.
