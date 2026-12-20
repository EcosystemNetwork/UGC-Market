import os from "node:os";
import path from "node:path";

/**
 * Shared by vitest.config.mjs and global-setup.ts, which run in the same process. The folder and port
 * come from its process id, so test runs started at the same time don't stop each other's database.
 */
export const TEST_DB_PREFIX = "ugc-market-test-pg-";
export const TEST_DB_PORT = Number(process.env.TEST_DB_PORT || 20000 + (process.pid % 12000));
export const testDbRoot = () => process.env.TEST_DB_DIR || os.tmpdir();
export const testDbDir = () => path.join(testDbRoot(), `${TEST_DB_PREFIX}${process.pid}`);
export const testDbUrl = () => process.env.TEST_DATABASE_URL || `postgresql://postgres@127.0.0.1:${TEST_DB_PORT}/ugc_market_test`;
