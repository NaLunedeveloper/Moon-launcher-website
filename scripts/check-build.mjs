import { access, stat } from "node:fs/promises";
import { join } from "node:path";

const root = new URL("../", import.meta.url).pathname;
const required = [
  "layero.json", "package.json", "server/index.js", "server/db.js", "server/catalog-storage.js", "server/schema.sql", "server/github-releases.js",
  "public/index.html", "public/styles.css", "public/site-redesign.css", "public/app.js",
  "public/assets/moon-logo.webp", "public/assets/moon-space-background.webp",
  "public/admin/index.html", "public/admin/admin.js",
  "public/account/index.html", "public/account/account.js",
  "functions/_middleware.js", "functions/_utils.js", "functions/_auth.js",
  "functions/api/health.js", "functions/api/news.js", "functions/api/catalog.js", "migrations/0009_moon_catalog_screenshots.sql", "site-overlay/owner-flow/0009_moon_catalog_screenshots.sql", "scripts/check-catalog-storage.mjs",
  "functions/api/catalog/[[path]].js", "functions/api/profile/[[path]].js",
  "functions/api/yggdrasil/[[path]].js",
  "functions/api/auth/register.js", "functions/api/auth/login.js",
  "functions/api/auth/logout.js", "functions/api/auth/me.js",
  "functions/api/auth/link-minecraft.js", "functions/api/auth/link-offline-minecraft.js",
  "functions/api/announcements.js", "functions/api/releases.js", "functions/api/versions.js",
  "functions/api/admin/news.js", "functions/api/admin/catalog.js",
  "functions/api/admin/releases.js", "functions/api/admin/versions.js",
  "functions/api/admin/console.js"
];
let failed = false;
for (const file of required) {
  try {
    const path = join(root, file);
    await access(path);
    const info = await stat(path);
    if (!info.isFile() || info.size === 0) throw new Error("empty or not a file");
    console.log(`OK  ${file}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL ${file}: ${error.message}`);
  }
}
if (failed) process.exit(1);
console.log(`\nLayero build check passed: ${required.length} required files are present.`);
console.log("This validates project structure; live PostgreSQL connectivity is checked by /api/health after Layero attaches the database.");
