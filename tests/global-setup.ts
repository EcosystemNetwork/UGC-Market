import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { TEST_DB_PORT, TEST_DB_PREFIX, testDbDir, testDbRoot, testDbUrl } from "./test-db.mjs";

/** PostgreSQL's server programs aren't on PATH on Debian, so look in the usual places too. */
function pgBin(): string {
  const debian = fs.existsSync("/usr/lib/postgresql") ? fs.readdirSync("/usr/lib/postgresql").sort((a, b) => Number(b) - Number(a)).map((v) => `/usr/lib/postgresql/${v}/bin`) : [];
  const found = [process.env.PG_BIN, ...debian, ...(process.env.PATH ?? "").split(":")].find((d) => d && fs.existsSync(path.join(d, "initdb")));
  if (!found) throw new Error("Tests need PostgreSQL: install it, set PG_BIN to its bin folder, or set TEST_DATABASE_URL to an empty test database.");
  return found;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0); // signal 0 only checks that the process exists
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Give the run its own database, never the one in .env: a private Postgres in the OS temp directory,
 * created here and removed afterwards. TEST_DATABASE_URL uses an existing empty database instead. Tests
 * leave rows behind in it, so its name must contain "test".
 */
export default function setup() {
  const root = path.resolve(import.meta.dirname, "..");
  const url = testDbUrl();
  const push = () =>
    execFileSync(path.join(root, "node_modules/.bin/prisma"), ["db", "push", "--skip-generate"], { cwd: root, env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });

  if (process.env.TEST_DATABASE_URL) {
    if (!new URL(url).pathname.includes("test")) throw new Error("Tests write to TEST_DATABASE_URL, so its database name must contain \"test\".");
    push();
    return;
  }

  const bin = pgBin();
  const dir = testDbDir();
  const remove = (dir: string) => {
    if (fs.existsSync(path.join(dir, "postmaster.pid"))) {
      try {
        execFileSync(path.join(bin, "pg_ctl"), ["-D", dir, "-m", "immediate", "-w", "stop"], { stdio: "ignore" });
      } catch {} // already gone after a crash
    }
    fs.rmSync(dir, { recursive: true, force: true });
  };
  const stop = () => remove(dir);
  // Clean up after runs that were killed before they could do it themselves.
  for (const name of fs.readdirSync(testDbRoot())) {
    const pid = name.startsWith(TEST_DB_PREFIX) ? Number(name.slice(TEST_DB_PREFIX.length)) : NaN;
    if (Number.isInteger(pid) && (pid === process.pid || !alive(pid))) remove(path.join(testDbRoot(), name));
  }
  execFileSync(path.join(bin, "initdb"), ["-D", dir, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-sync"], { stdio: "ignore" });
  execFileSync(path.join(bin, "pg_ctl"), ["-D", dir, "-l", path.join(dir, "log"), "-o", `-p ${TEST_DB_PORT} -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off`, "-w", "start"], { stdio: "ignore" });
  try {
    push(); // also creates the database
  } catch (e) {
    stop();
    throw e;
  }
  return stop;
}
