import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Build a fresh test database from prisma/schema.prisma once per run. Must match the path in vitest.config.mjs.
 * The file belongs to the test suite alone, so it is deleted and recreated rather than reset in place.
 */
export default function setup() {
  const root = path.resolve(import.meta.dirname, "..");
  const dbFile = path.join(process.env.TEST_DB_DIR || os.tmpdir(), "ugc-market-test.db");
  if (!path.basename(dbFile).startsWith("ugc-market-test")) throw new Error(`refusing to delete ${dbFile}`);
  for (const f of [dbFile, `${dbFile}-journal`]) fs.rmSync(f, { force: true });
  execFileSync(path.join(root, "node_modules/.bin/prisma"), ["db", "push", "--skip-generate"], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: `file:${dbFile}` },
    stdio: "pipe",
  });
}
