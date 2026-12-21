#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

SOURCE_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SOURCE_DIR"

command -v node >/dev/null 2>&1 || { echo "Node.js не найден. Установи: pkg install nodejs-lts" >&2; exit 1; }
node ./scripts/check-build.mjs

if [[ -n "${TERMUX_VERSION:-}" || "$(uname -m)" == "aarch64" && -d /data/data/com.termux ]]; then
  cat <<'INFO'

Исходники Moon Launcher проверены.
Публикация из Termux на Android ARM64 невозможна: Wrangler/workerd не поддерживает эту платформу.
Развёртывание выполняется workflow в GitHub Actions на Linux.

Добавь в GitHub → Settings → Secrets and variables → Actions три секрета:
  CLOUDFLARE_API_TOKEN
  CLOUDFLARE_ACCOUNT_ID
  MOON_ADMIN_TOKEN

Затем открой GitHub → Actions → Deploy Moon Launcher to Cloudflare Pages → Run workflow.
INFO
  exit 0
fi

command -v npm >/dev/null 2>&1 || { echo "npm не найден." >&2; exit 1; }
npm install
npx wrangler login
npx wrangler pages deploy public --project-name moon-launcher
