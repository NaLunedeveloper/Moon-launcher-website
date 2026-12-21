import assert from "node:assert/strict";
import { safeAccount } from "../functions/_auth.js";

const base = {
  id: 1,
  username: "MoonTester",
  minecraft_username: "",
  minecraft_uuid: "",
  offline_minecraft_username: "",
  created_at: "2026-12-21T00:00:00.000Z",
  last_login_at: null,
  is_banned: 0
};

const user = safeAccount({ ...base, role: "user", staff_role: null });
assert.equal(user.role, "user");
assert.equal(user.verification_badge, false);
assert.equal(user.permissions.admin_console, false);
assert.equal(user.permissions.manage_roles, false);

const developer = safeAccount({ ...base, role: "user", staff_role: "developer" });
assert.equal(developer.role, "developer");
assert.equal(developer.verification_badge, true);
assert.equal(developer.role_badge_label, "DEV");
assert.equal(developer.permissions.admin_console, false);
assert.equal(developer.permissions.developer_tools, true);

const moderator = safeAccount({ ...base, role: "user", staff_role: "moderator" });
assert.equal(moderator.role, "moderator");
assert.equal(moderator.verification_badge, true);
assert.equal(moderator.role_badge_label, "MOD");
assert.equal(moderator.permissions.admin_console, true);
assert.equal(moderator.permissions.moderate_catalog, true);
assert.equal(moderator.permissions.manage_site, false);
assert.equal(moderator.permissions.manage_roles, false);

const admin = safeAccount({ ...base, role: "admin", staff_role: null });
assert.equal(admin.permissions.admin_console, true);
assert.equal(admin.permissions.manage_site, true);
assert.equal(admin.permissions.manage_roles, false);

const owner = safeAccount({
  ...base, role: "owner", staff_role: null,
  minecraft_username: "NaLune", minecraft_uuid: "0123456789abcdef0123456789abcdef"
});
assert.equal(owner.role, "owner");
assert.equal(owner.creator_badge, true);
assert.equal(owner.verification_badge, true);
assert.equal(owner.permissions.admin_console, true);
assert.equal(owner.permissions.manage_roles, true);
assert.equal(owner.permissions.manage_users, true);
assert.equal(owner.permissions.manage_site, true);

console.log("Moon Account role permissions and verified badges passed.");
