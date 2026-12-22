# Tests

Acceptance tests from [docs/SPEC.md §9](../docs/SPEC.md). They call the real route handlers against a throwaway Postgres database, with the offline AI provider. There is no browser and no running server.

```bash
npm test                          # all offline tests
RUN_CLAUDE_TESTS=1 npm test -- tests/live   # also run the billed Claude tests (spec ★)
RUN_LIVE_AI=ollama npm test -- tests/live   # the same tests on the local model (or altare)
```

| File | Covers (spec §9) |
|---|---|
| `unit/open-models.test.ts` | Ollama and Altare providers against a stub server: request shape, corrective retry, error messages |
| `unit/schemas.test.ts` | 6, offline 8/9, wizard input normalization, Markdown export |
| `api/auth-tenancy.test.ts` | 1, 4, 25 |
| `api/generation.test.ts` | 6, 8, 9, 10, 12, 14 |
| `api/generation-failure.test.ts` | 11 |
| `api/editor.test.ts` | 15, 16, 17, section AI actions |
| `api/export-templates-billing.test.ts` | 21, 23, 24 |
| `api/marketplace.test.ts` | Paid briefs, applications, escrow, review/release, refunds, ratings, agent REST + MCP, webhook signatures |
| `api/marketplace-ai.test.ts` | Paid AI roster hire rendered through the video pipeline |
| `api/marketplace-ops.test.ts` | Video uploads and access, auto-approve and cron, admin dispute resolution, notifications |
| `api/storage.test.ts` | Disk and S3-compatible storage (fake S3 server), delivery upload failures, admin video playback, brand updates read state |
| `api/script-selection.test.ts` | 18: picking a script, stale marks, rebuild, copies, refusals |
| `api/token-usage.test.ts` | Tokens recorded on jobs; only the picked script is sent |
| `unit/section-versions.test.ts` | Upgrading stored sections |
| `live/claude.test.ts` | ★ 8, 9, 13 (skipped unless `RUN_CLAUDE_TESTS=1`) |

Not covered yet: 2, 3, 5, 7 (redirects, autosave timing and prefill in the browser), 27, 28 (accessibility, performance). These need Playwright. Tests for gaps G1–G9 are added with those features.

## How it works

- `global-setup.ts` starts a private Postgres in the OS temp directory, creates the schema with `prisma db push` and removes it afterwards. It needs PostgreSQL installed (not running); set `PG_BIN` if it isn't found, or `TEST_DATABASE_URL` to use another empty database. Tests leave rows behind in it, so its name must contain "test". Tests never use the `DATABASE_URL` in `.env`.
- `setup.ts` replaces `next/headers` `cookies()` with an in-memory jar, and captures `next/server` `after()` callbacks. Tests run background jobs with `flushJobs()`.
- `harness.ts` has `signUp`, `as(user)`, `onboard`, `createCampaign`, `generate`, and `call(handler, …)`.
- `MOCK_AI_DELAY_MS=0` removes the offline provider's artificial delay.

## Running with an outside Vitest install

`vitest.config.mjs` doesn't import from `vitest`, so it also loads when Vitest is installed somewhere else. That was needed while this repo's `node_modules` was a symlink npm couldn't update. Point `VITEST_HOME` at that install:

```bash
VITEST_HOME=/path/to/dir-with-vitest node $VITEST_HOME/node_modules/vitest/vitest.mjs run
```
