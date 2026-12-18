import path from "node:path";
import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { sql } from "drizzle-orm";
import { env } from "../env";
import * as schema from "./schema";
import { pgSsl } from "./tls";

/**
 * Both drivers expose the same Drizzle query API, so the app is typed against
 * the node-postgres flavour and the embedded database is used through it.
 */
export type Db = NodePgDatabase<typeof schema>;

const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");

type Handle = {
  db: Db;
  close: () => Promise<void>;
  migrate: () => Promise<void>;
  /** The embedded database itself, for backups (null for a server database). */
  pglite: PGlite | null;
};

export function openDatabase(databaseUrl: string): Handle {
  if (databaseUrl.startsWith("pglite:")) {
    const target = databaseUrl.slice("pglite:".length);
    let client: PGlite;
    if (target === "memory" || target === "") {
      client = new PGlite();
    } else {
      const dir = path.resolve(target);
      mkdirSync(dir, { recursive: true });
      client = new PGlite(dir);
    }
    const db = drizzlePglite(client, { schema });
    return {
      db: db as unknown as Db,
      close: () => client.close(),
      migrate: () => migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER }),
      pglite: client,
    };
  }
  const pool = new Pool({ connectionString: databaseUrl, max: 10, ssl: pgSsl(databaseUrl) });
  const db = drizzlePg(pool, { schema });
  return {
    db,
    close: () => pool.end(),
    migrate: () => migratePg(db, { migrationsFolder: MIGRATIONS_FOLDER }),
    pglite: null,
  };
}

const GLOBAL_KEY = "__karthikeyaFoodsDb";
type GlobalWithDb = typeof globalThis & { [GLOBAL_KEY]?: Promise<Handle> };

/**
 * The shared connection for the running app. The embedded development
 * database migrates itself and loads the draft catalogue on first use; a
 * server database is migrated (`npm run db:migrate`) and seeded
 * (`npm run db:seed`) as deployment steps.
 */
export async function getDb(): Promise<Db> {
  const g = globalThis as GlobalWithDb;
  g[GLOBAL_KEY] ??= (async () => {
    const handle = openDatabase(env().databaseUrl);
    if (env().databaseUrl.startsWith("pglite:")) {
      await handle.migrate();
      const [{ count }] = await handle.db.select({ count: sql<number>`count(*)::int` }).from(schema.products);
      if (count === 0) {
        const { seedCatalogue } = await import("../catalogue-seed");
        await seedCatalogue(handle.db);
      }
    }
    return handle;
  })();
  return (await g[GLOBAL_KEY]).db;
}

export { schema };
