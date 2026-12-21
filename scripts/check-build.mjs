import { access, stat } from "node:fs/promises";
import { join } from "node:path";

const root = new URL("../", import.meta.url).pathname;
const required = [
  "public/index.html", "public/styles.css", "public/app.js",
  "public/assets/moon-logo.webp", "public/assets/moon-space-background.webp",
  "public/admin/index.html", "public/admin/admin.js", "public/account/index.html", "public/account/account.js", "functions/api/profile/[[path]].js",
  "functions/_middleware.js", "functions/_utils.js", "functions/_auth.js",
  "functions/api/health.js", "functions/api/news.js", "functions/api/catalog.js", "functions/api/auth/register.js", "functions/api/auth/login.js", "functions/api/auth/logout.js", "functions/api/auth/me.js", "functions/api/auth/link-minecraft.js", "functions/api/announcements.js",
  "functions/api/releases.js", "functions/api/versions.js",
  "functions/api/admin/news.js", "functions/api/admin/catalog.js", "functions/api/admin/releases.js", "functions/api/admin/versions.js", "functions/api/admin/console.js",
  "migrations/0001_init.sql", "migrations/0002_accounts.sql", "migrations/0008_moon_account_staff_roles.sql", "wrangler.toml"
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
console.log(`\nBuild check passed: ${required.length} required files are present.`);
console.log("This check verifies project structure; it does not deploy the site or test a live Cloudflare account.");
