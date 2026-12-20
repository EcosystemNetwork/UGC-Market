// Plain-object config (no `vitest/config` import) so it also loads when Vitest runs from outside
// this repo's node_modules: set VITEST_HOME to that install's directory. See tests/README.md.
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const dbFile = path.join(process.env.TEST_DB_DIR || os.tmpdir(), "ugc-market-test.db");

const alias = [
  { find: /^@\//, replacement: path.join(root, "src") + "/" },
  { find: /^server-only$/, replacement: path.join(root, "tests/stubs/empty.ts") },
];
if (process.env.VITEST_HOME) {
  alias.push({ find: /^vitest$/, replacement: path.join(process.env.VITEST_HOME, "node_modules/vitest") });
}

const config = {
  resolve: { alias },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/setup.ts"],
    // One SQLite file shared by every test file: run them one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
    env: {
      DATABASE_URL: `file:${dbFile}`,
      AI_PROVIDER: "mock",
      MOCK_AI_DELAY_MS: "0",
      SESSION_SECRET: "test-session-secret-not-for-production",
    },
  },
};

export default config;
