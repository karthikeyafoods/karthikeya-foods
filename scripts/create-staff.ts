/**
 * Create a staff account. Use it once to create the owner; the owner adds
 * everyone else from the staff app (Phase 4).
 *
 *   npm run staff:create -- --email owner@example.com --name "Owner" --role owner
 *
 * Prints a one-time password. The person signs in at /staff/sign-in with it,
 * sets up an authenticator app, then chooses their own password.
 */
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { createStaff } from "../src/lib/auth/staff";
import { openDatabase } from "../src/lib/db";
import { env } from "../src/lib/env";
import { DEFAULT_ROLES, STAFF_ROLES } from "../src/lib/roles";

async function main() {
  const { values } = parseArgs({
    options: { email: { type: "string" }, name: { type: "string" }, role: { type: "string" } },
  });
  const role = values.role;
  const allowed: string[] = [...STAFF_ROLES, ...DEFAULT_ROLES.map((item) => item.key)];
  if (!values.email || !values.name || !role || !allowed.includes(role)) {
    throw new Error(`Usage: npm run staff:create -- --email <email> --name <name> --role <owner|${DEFAULT_ROLES.map((item) => item.key).join("|")}>`);
  }
  const handle = openDatabase(env().databaseUrl);
  await handle.migrate();
  const password = randomBytes(12).toString("base64url");
  const staff = await createStaff(handle.db, { email: values.email, name: values.name, role, password, temporary: true }, null);
  await handle.close();
  console.log(`Created ${staff.roleName} ${staff.email} in the ${env().appEnv} database.`);
  console.log(`One-time password (shown once): ${password}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
