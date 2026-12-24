# Hackathon log

- **Project:** UGC Market
- **Event:** Build Break
- **What it does:** Turns a brand's product brief into a creator-ready UGC campaign, renders finished AI-presenter videos from its scripts, and lets brands hire human creators or AI models through paid briefs with escrow.
- **Live app:** https://ugcmarket.netlify.app
- **Repo:** https://github.com/EcosystemNetwork/UGC-Market
- **Frontend:** Other (Next.js container on Railway, with Netlify as the public proxy)
- **Convex deployment:** not deployed (runs on a local Convex backend so far)
- **Components:** none
- **Partner stack:** convex, firecrawl, hedra
- **Convex features:** schema, indexes, realtime queries, mutations, actions, scheduled functions, crons, custom JWT auth
- **Auth:** Other (email and password, using `bcryptjs` and `jose`; Convex verifies tokens the app signs)
- **AI models:** code defaults, one writing and one video provider active at a time: `claude-opus-5-5`, `gpt-oss:20b` or `deepseek-v4.1-flash` for writing; `veo-31` in fast mode with `nano-banana` through Hedra, `google/veo-3-1-fast` with `google/nano-banana`, or `fal-ai/veo3.1/fast/image-to-video` with `fal-ai/nano-banana/edit`, for video; `eleven_multilingual_v2`, `eleven_multilingual_sts_v2` and `eleven_multilingual_ttv_v2` for voice
- **Started:** 2026-12-20T09:11:14Z
- **Last updated:** 2026-12-23T09:35:17Z

## Partner evidence

- **Convex:** pushes live job progress, team activity and unread counts to open pages, and runs the product import (`convex/schema.ts`, `convex/jobs.ts`, `convex/inbox.ts`, `convex/productImports.ts`, `src/lib/live.ts`, `src/components/live.tsx`). Accounts, campaigns and payments stay in Postgres.
- **Firecrawl:** reads a brand's product page to fill in a campaign's product details; needs `FIRECRAWL_API_KEY`, and has only been run against a stand-in (`convex/firecrawl.ts`, `convex/productImports.ts`)
- **Hedra:** renders final videos and product frames; optional, active when `HEDRA_API_KEY` is set, and has only been run against a stand-in (`src/lib/video/provider.ts`)

## Log

### 2026-12-20 - f89d1b3
First commit, holding several days of work: the oldest source files are dated
2026-12-15, and file times are weaker evidence than commits. It includes the
campaign wizard and staged generation pipeline (`src/lib/ai/pipeline.ts`), AI
video rendering with ffmpeg (`src/lib/video/`), the creator marketplace with
escrow (`src/lib/marketplace/`), REST and MCP access for agents
(`src/app/api/v1/`, `src/app/api/mcp/route.ts`), an Atlassian Forge add-on (since
removed), and tests.

### 2026-12-20 - d9aafcf
Fixed payment faults: a hire's status is claimed before money moves, late
payments are refunded, and failed payouts are retried
(`src/lib/marketplace/service.ts`). Moved from SQLite to Postgres and added
optional S3-compatible file storage (`src/lib/storage.ts`), an updates page, and
brand-uploaded models (`src/lib/own-models.ts`). Total budgets in pasted briefs
are now read as totals (`src/lib/marketplace/from-document.ts`).

### 2026-12-22 - 3060f1e
Brands can pick which script a campaign produces, and sections built from a
different or since-edited script are detected and can be rebuilt
(`src/lib/selections.ts`, `src/app/api/campaigns/[id]/rebuild/route.ts`). Added
open-model providers for writing, local or hosted (`src/lib/ai/open-models.ts`).

### 2026-12-23 - c38220c
Removed the Atlassian Forge add-on. Agents can still turn a document into a brief
draft through the API
(`src/app/api/v1/briefs/from-document/route.ts`).

### 2026-12-23 - working tree
Finished video is now sold by the second, from 8 seconds to 20 minutes, through
plans or one-off packs (`src/lib/pricing.ts`). Checkout and subscription changes
go through Stripe and are granted by its webhook (`src/lib/billing.ts`); this has
not been run with a real Stripe key. Long scripts are written in chapters
(`src/lib/video/script.ts`), a failed clip is retried once, and failed renders
give their seconds back (`src/lib/video/pipeline.ts`). Added the Netlify proxy
config (`netlify.toml`) and tests for pricing, billing and long scripts.

### 2026-12-23 - working tree
Added Convex. Generation and render progress is now pushed to every open tab, and
the sidebar shows what the team has in progress (`convex/jobs.ts`,
`src/components/live.tsx`). Brands can paste a product link and Firecrawl fills
in the empty campaign fields (`convex/productImports.ts`,
`src/components/ProductImport.tsx`). Added Hedra as a video renderer
(`src/lib/video/provider.ts`). Convex features: schema, indexes, queries,
mutations, a scheduled action, a cron, custom JWT auth. Covered by
`tests/convex/convex.test.ts` and `tests/unit/hedra.test.ts`.
