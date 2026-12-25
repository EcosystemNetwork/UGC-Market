# UGC Market

AI campaign generator for user-generated content. A brand describes a product, audience, budget and creative direction; UGC Market produces a complete, structured, creator-ready campaign package that can be edited, versioned, reused and exported.

This repository implements **Phase 1 (AI Campaign Generator)** from the PRD, plus a first version of the **creator marketplace** (paid briefs, applications, escrow, a public directory and AI-agent access).

## What works

- **Accounts and tenancy:** email/password sign-up, signed session cookie, one organization per account with owner/admin/editor/viewer roles. Every query is scoped to the organization.
- **Brand onboarding:** required business profile (name, website, category, description, audience, platforms, location, budget) plus optional guidelines and references. New campaigns are prefilled from it.
- **Six-step campaign wizard:** objective, product, audience, configuration, creative direction, generate. It autosaves as you type and can be resumed.
- **Generation engine** ([src/lib/ai/pipeline.ts](src/lib/ai/pipeline.ts)): asynchronous job with visible progress, nine stages as in the PRD. The stages are brief analysis, audience, strategy, concepts, scripts, shot list, deliverables, compliance/quality check, then compile (brief, recruitment kit, admin pack). Each stage returns JSON validated against a zod schema ([src/lib/campaign-schema.ts](src/lib/campaign-schema.ts)) and is saved as soon as it finishes, so a failure never loses earlier work.
- **Campaign workspace:** nine sections (strategy, creator brief, 5 concepts, 3 scripts with alternative hooks, shot list, deliverables and usage rights, recruitment kit, administration, quality scores). Each section offers:
  - edit by hand
  - regenerate, alternative, expand, simplify, change tone, translate
  - copy as Markdown
  - version history with restore
  - save as template
  - approve. Approved sections are locked against replacement and kept when the whole campaign is regenerated.
- **Finished videos** ([src/lib/video/](src/lib/video/)): on a campaign page, pick a script, a roster presenter and a style, then click *Render video*. Claude first adapts the script for an openly-AI presenter: no personal-use or results claims, placeholders removed, at most 20 words per shot, and the changes listed for the brand. Each shot becomes a 4/6/8 s image-to-video clip with native speech (Pollo API, Veo 3.1 Fast by default). ffmpeg then crops to 1080×1920, burns in captions, the headline, the real product image and an always-on "AI-generated" label, adds an end card and joins it all into one MP4. The video streams in the app (Range requests work) and can be downloaded. Quotas: 1 / 5 / 20 / 80 videos a month. Without `POLLO_API_KEY`, an offline preview (still image with captions, no speech) runs the whole flow for free.
- **Export:** PDF (print-optimised page → Save as PDF), Markdown, JSON.
- **Templates:** save a whole campaign or a single section. "Use template" and "Duplicate" create a new campaign; the source stays unchanged.
- **Plans and pricing** ([src/lib/pricing.ts](src/lib/pricing.ts)): finished video is sold by the second (8 seconds to 20 minutes). Free / Starter / Growth / Agency include seconds each month; packs of seconds can be bought without a plan and never expire. A final render reserves the length picked, then only the seconds delivered are kept; failed renders are free. Campaign writing and AI edits are included up to a monthly cap.
- **Dashboard:** active/total campaigns, generations left, upcoming deadlines, recent campaigns, activity from the audit log.
- **Trust rules:** built into every prompt. No fabricated testimonials or unsupported claims, sponsorship and gifting disclosure required, and footage is licensed, not transferred.

Engineering spec, gap list and Supabase target schema: [docs/SPEC.md](docs/SPEC.md), [supabase/migrations/](supabase/migrations/).

## Run it

```bash
npm install
cp .env.example .env        # then set SESSION_SECRET (openssl rand -hex 32)
npx prisma db push          # creates the tables (set DATABASE_URL to a Postgres database first)
npm run dev                 # http://localhost:3000
```

### Convex: live updates and product import

[Convex](https://convex.dev) pushes job progress, the team's running jobs and unread counts to open pages, and runs the product import. Postgres stays the record for accounts, campaigns and money. Without Convex the app polls instead and hides the import.

```bash
npx convex dev              # leave running; the first run creates a deployment (local if you aren't logged in)
npm run convex:setup        # creates the key that lets Convex trust this app's logins; then restart the app
npx convex env set FIRECRAWL_API_KEY fc-...   # product import, from firecrawl.dev
```

- **Access** ([convex/access.ts](convex/access.ts)): the app signs a 10-minute token naming the user and organization ([src/lib/convex-auth.ts](src/lib/convex-auth.ts)), and every query reads the organization from it. Only the app's server can write live copies.
- **Live copies** ([src/lib/live.ts](src/lib/live.ts)): sent after each job change. A failed copy never affects the job, and pages still check the job every 10 seconds.
- **Product import** ([convex/productImports.ts](convex/productImports.ts)): Firecrawl reads the product page, and its facts fill the wizard's empty fields. 20 imports an hour per organization.
- **Production:** `npx convex login`, `npx convex deploy`, `npm run convex:setup -- --prod`, set `FIRECRAWL_API_KEY` with `npx convex env set --prod`, then set `CONVEX_URL` and `CONVEX_AUTH_PRIVATE_KEY` on Railway.

### AI provider

- **No credentials:** an offline template generator fills every section, so the whole product works without an API key. Its output is formulaic, and *Change tone* / *Translate* need a real model.
- **Local model:** install [Ollama](https://ollama.com), run `ollama pull gpt-oss:20b`, and set `AI_PROVIDER=ollama`. Campaign data stays on the machine. It only works where Ollama runs, so a hosted deployment needs one of the other options.
- **Altare:** set `ALTARE_API_KEY` and `AI_PROVIDER=altare` to use hosted open models (`ALTARE_MODEL`, default `deepseek-v4.1-flash`). The Altare team needs a Token Plan or API credit.
- **Claude:** set `ANTHROPIC_API_KEY` in `.env`. Or run `ant auth login` and set `AI_PROVIDER=anthropic`. The app uses `claude-opus-5-5` (override with `ANTHROPIC_MODEL`) with structured outputs, and server-side refusal fallbacks are enabled. The provider sits behind an interface in [src/lib/ai/provider.ts](src/lib/ai/provider.ts), so swapping models or vendors doesn't touch the pipeline.

## Creator marketplace

A campaign can be posted as a **paid brief**: price per creator, number of creators, who may apply (human creators, AI roster models, or both) and deadlines. Code lives in [src/lib/marketplace/](src/lib/marketplace/).

- **Applications.** Human creators sign up at `/signup?as=creator`, get a public profile (`/creators/<handle>`) and apply from `/briefs`. When a brief opens, the best-fit roster models (shortlisted ones first) apply automatically. AI applicants are always labelled.
- **Escrow.** Accepting an applicant creates a hire. An owner or admin pays the creator's price **plus an 18% service fee** (`MARKETPLACE_FEE_BPS`) into escrow; the creator gets the full price. Creators deliver a video link (AI models cost the per-second video price for 30 seconds, never more than the brief's price, with no fee and one revision; their videos don't use the plan's seconds). The brand approves, which releases the payment, or asks for a revision (2 per hire), or opens a dispute. Hires can be cancelled and refunded before delivery. Every money movement is a `LedgerEntry`.
- **Stripe.** Connect with separate charges and transfers: Checkout charges the brand; on approval a transfer goes to the creator's Express account (`/api/creator/payouts` runs onboarding). Webhook: `/api/stripe/webhook` (events listed under *Before production*). Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `APP_URL`. **Without a key, payments are simulated outside production** and refused in production.
- **Directory.** `/creators` lists human creators and the AI roster with filters (type, platform, max price, location, verified). "Verified" means Stripe verified the creator's payout identity.
- **Deliveries.** Creators upload the video file (MP4, MOV or WebM, up to 500 MB, `MAX_DELIVERY_MB`) or share a link. Uploads stream to `DELIVERY_STORAGE_DIR` (default `storage/deliveries/`), are checked by their bytes, and are served with Range support only to the hiring brand, the creator and platform admins.
- **Review window.** A delivered video the brand doesn't review within 4 days (`MARKETPLACE_REVIEW_DAYS`) is approved and paid automatically; both sides see the deadline. The sweep runs when brief or creator pages load, and from `/api/cron/marketplace` (call it hourly with `Authorization: Bearer $CRON_SECRET`). Disputed hires are never auto-approved. The same cron call retries payouts and refunds Stripe rejected, so it must be scheduled before taking real payments.
- **Disputes.** Either side can open one; the money stays in escrow. Platform admins resolve them at `/admin/disputes` by paying the creator or refunding the brand, with a note sent to both. The submitted video, uploaded or AI-rendered, plays on that page. Make someone an admin with `npx tsx prisma/make-admin.ts <email>`.
- **Notifications.** Each step (new applicant, hired, paid into escrow, video delivered, revision, approved or paid, cancelled, dispute opened or resolved) is stored as a `Notification` and emailed after the response through Resend when `RESEND_API_KEY` and `EMAIL_FROM` are set. Without a key they're logged in dev. Creators see theirs under Updates on `/creator`; brand members see theirs on `/updates`, with an unread count in the sidebar.
- **File storage.** Rendered videos, deliveries and product images go to local disk by default. Set `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` (plus `S3_REGION` and `S3_ENDPOINT` for R2, Supabase, MinIO and others) to keep them in a private S3-compatible bucket ([src/lib/storage.ts](src/lib/storage.ts)). The app still checks access and streams the files itself. Files already on disk keep working; move them with `npx tsx --env-file=.env prisma/move-storage-to-bucket.ts`.
- **AI agents.** Owners and admins create keys under Settings → Agent access. Agents use REST (`/api/v1/creators`, `/api/v1/briefs`, `/api/v1/applications/:id`) or MCP (`/api/mcp`, stateless Streamable HTTP). They can search, draft briefs, accept, request revisions and recommend a release; **publishing, paying, cancelling and releasing always wait for a person in the app.** Setup guide: `/for-agents`.

## Deployment

- **Public address:** https://ugcmarket.netlify.app. Netlify only passes requests on ([netlify.toml](netlify.toml)); it doesn't build or run the app.
- **App:** one Railway service (project `ugc-market`), built from the [Dockerfile](Dockerfile), with ffmpeg and a volume at `/data`. Netlify functions have neither ffmpeg nor a lasting disk, and renders outlast their time limit.
- **Database:** Neon `neondb`. `prisma db push` runs at container start and stops the deploy if a change would lose data.
- **Settings:** set all environment variables on Railway, none on Netlify. `APP_URL` is the Netlify address; `PUBLIC_MEDIA_URL` is the Railway address.
- **Shipping a change:** a push to GitHub doesn't update the app. Run `railway up -p <project id> -e production -s ugc-market-app` from a clean checkout.

## Before production

| Gap | Where |
|---|---|
| Schema changes | `prisma db push` applies `schema.prisma` directly and refuses destructive changes; move to `prisma migrate` before changing live tables. The older design in `supabase/migrations/` isn't used |
| Payments (Stripe) | Plans, packs of seconds and marketplace escrow follow Stripe's documented REST API and are tested against a stand-in, but haven't been run with a real key. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`; point the webhook at `/api/stripe/webhook` with `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.updated`, `customer.subscription.deleted` and `account.updated`. In test mode, buy a pack, start, upgrade and cancel a plan, and do one hire before launch |
| Long videos | Clips are at most 8 seconds, so a 20-minute video is 150 or more clips rendered in-process. A deploy or restart during a render loses the clips already paid for (the customer gets the seconds back) |
| Marketplace operations | Set `CRON_SECRET` and schedule `/api/cron/marketplace`. Verify a sending domain for `EMAIL_FROM` in Resend. |
| Background worker | Jobs run in-process via `after()`. Needs a long-lived Node server. On serverless, move `runGeneration` to a queue/worker. Jobs stuck over 15 min are marked failed. |
| Rate limiting | In-memory, single instance ([src/lib/rate-limit.ts](src/lib/rate-limit.ts)); use Redis when scaling out |
| File uploads | Product images are uploaded (same storage as videos); logos and references are still URL fields |
| Team invites, email verification, password reset | Not built |
| PDF | Browser print-to-PDF, not server-rendered |
| Video storage | MP4s stay on local disk unless the `S3_*` settings are set. Bucket storage is tested against a fake S3 server and its request signing matches AWS's botocore, but it hasn't been run with a real bucket yet. Renders run in-process for several minutes, so they need the background worker above even more |
| Hedra | With `HEDRA_API_KEY`, finals render on [Hedra](https://www.hedra.com/docs) (Veo 3.1 Fast) instead of Pollo, with no public address needed. Built from its documented API and tested against a stand-in, not yet run with a real key |
| Live video provider | The Pollo path follows [Pollo's documented API](https://docs.pollo.ai) but hasn't been run with a real key yet; run one render and check cost and lip-sync before launch. Pollo downloads first frames from this app (`/api/render-frames/…`), so finals need a public https `PUBLIC_MEDIA_URL` or `APP_URL`; on localhost, use a tunnel |

## Layout

```
src/lib/campaign-schema.ts   wizard input, section schemas, statuses
src/lib/ai/                  provider abstraction, prompts, pipeline, offline generator
src/lib/sections.ts          versioned section storage
src/app/api/                 route handlers (auth, campaigns, sections, jobs, templates, billing, export)
src/app/(app)/               signed-in app: dashboard, campaigns, wizard, workspace, templates, billing, settings
src/components/              wizard, workspace, structured viewer/editor
```
