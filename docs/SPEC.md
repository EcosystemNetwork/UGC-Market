# UGC Market: Engineering Specification (Milestone 1)

Status: draft for review, 2026-12-15
Scope: Milestone 1, the AI campaign generator. The creator marketplace (P1) and execution infrastructure (P2) are out of scope. This spec names the seams they plug into.

This spec describes the code in this repository as it stands, then the changes needed to meet the milestone. Where the two differ, the change is marked **[Gap]** and listed in §10.

---

## 1. Milestone definition

A brand can:

1. Land on the marketing page and sign up.
2. Complete brand onboarding once.
3. Create a campaign through a six-step wizard.
4. Generate a complete campaign whose sections are all schema-validated JSON.
5. Edit, regenerate and approve each section in a structured editor, with version history.
6. Select the script to produce. The creator brief then rebuilds from the selected script, the product, the deliverables and the deadlines.
7. Export to PDF, Markdown or JSON.
8. Find saved campaigns and templates on the dashboard.
9. Hit plan limits enforced by a billing layer that Stripe can later drive without schema changes.

Non-goals: creator accounts, applications, messaging, submissions, contracts, payments to creators.

---

## 2. Architecture

| Layer | Current | Target (decided 2026-12-15) |
|---|---|---|
| Framework | Next.js 16.5 App Router, React 19, TypeScript, Tailwind 4 | Same |
| Database | Prisma 6 on SQLite (`prisma/schema.prisma`) | Supabase Postgres. Migrations in `supabase/migrations/`, row-level security on every table |
| Auth | Email and password, bcrypt, HS256 JWT cookie (`src/lib/auth.ts`) | Supabase Auth (email and password, magic link, Google) via `@supabase/ssr`, with the session refreshed in `src/proxy.ts` |
| Files | URL fields only | Supabase Storage: `brand-assets` (logos, product images), `exports` (rendered PDFs) |
| AI | Claude `claude-opus-5-5` via `@anthropic-ai/sdk` `beta.messages.parse` + `zodOutputFormat`, server-side refusal fallback; offline mock provider | Same |
| Jobs | In-process `after()` with database job rows | Phase A: same. Phase B: a Supabase queue (`pgmq`) drained by a worker, for serverless hosting |
| Billing | Plan and usage tables; dev-only plan switch | Stripe Checkout and Billing webhooks write the same `subscriptions` row |

Next.js 16 conventions this codebase must follow (see `AGENTS.md` and `node_modules/next/dist/docs/`):

- `cacheComponents` is on. Anything that reads cookies, params or the database sits under `<Suspense>` or a `loading.tsx`.
- Request interception lives in `src/proxy.ts`, not `middleware.ts`.
- Route handlers receive `params` as a promise and are typed with `RouteContext<"/path">`.

### 2.1 Supabase migration plan

The data access is already isolated: `src/lib/db.ts`, `sections.ts`, `campaigns.ts`, `plans.ts` and `auth.ts` are the only modules that touch Prisma. The swap happens behind those modules:

1. Apply `supabase/migrations/20261215000000_init.sql` (§4).
2. Replace `src/lib/auth.ts` with Supabase Auth. Keep the `getCtx()` → `{ user, org, permissions }` contract so route handlers don't change.
3. Rewrite the five data modules against `@supabase/supabase-js`. Use the server client (user session, RLS enforced) for reads and writes. Use the service-role client only in the job runner.
4. Move section-version allocation into the `save_section` Postgres function (§4.3). This removes the retry loop on unique-constraint races.
5. Delete Prisma and `prisma/dev.db`. Port `prisma/seed-core-models.ts` to `supabase/seed.sql`.

Acceptance for the swap: every test in §9 passes unchanged against the Supabase build.

---

## 3. Screens

`(app)` routes require a session. Without one they redirect to `/signin?next=…`. All signed-in screens share `src/app/(app)/layout.tsx`: logo, `AppNav`, and an org and plan badge.

| Route | Purpose | Key components | States |
|---|---|---|---|
| `/` | Marketing landing: value proposition, how it works (brief → campaign → creators), sample output, pricing, CTA | `SiteHeader` | Static, prerendered |
| `/signup`, `/signin` | Account creation (name, email, password, business name) and sign-in | `AuthForm`, `Field` | Inline field errors; 409 on duplicate email links to sign-in; 429 message |
| `/onboarding` | Required brand profile: name, website, category, description, audience, platforms, location, budget; optional guidelines and references | `BrandProfileForm` | Redirects to `/dashboard` once complete. Incomplete profiles are sent back here from any `(app)` route |
| `/dashboard` | Active and total campaigns, generations left, upcoming deadlines, recent campaigns, recent activity | Server components under `Suspense` | Empty state: "Create your first campaign" |
| `/campaigns` | Campaign list with status, updated time and filter by status | Server list | Empty state |
| `/campaigns/new` | Start blank, from a template, or duplicate | `NewCampaignActions` | Plan-limit message (402) |
| `/campaigns/[id]/setup` | Six-step wizard: Objective → Product → Audience → Configuration → Creative → Generate. Autosaves, resumable, prefilled from the brand profile | `CampaignWizard`, `Field`, `GenerationProgress` | Step validation; `missingRequired()` blocks Generate with a list of missing fields; progress view while the job runs |
| `/campaigns/[id]` | Campaign editor (§3.1) | `CampaignWorkspace`, `SectionPanel`, `StructuredContent` | Generating (locked, progress); partial (failed job, earlier sections kept, Retry); ready; read-only for viewers |
| `/campaigns/[id]/print` | Print-optimized full campaign; opens the print dialog | `StructuredContent`, `PrintOnLoad` | Outside the app shell |
| `/templates` | Saved campaign and section templates: use, delete | `NewCampaignActions` | Plan template cap |
| `/billing` | Current plan, usage meters, plan cards, credit pack | `BillingActions` | Owners and admins only |
| `/settings` | Edit brand profile; later team members | `BrandProfileForm` | |

### 3.1 Campaign editor

The decision from the roadmap: a structured editor bound to one campaign record, not a chatbot.

**Target layout** (three panes, ≥1024px; collapses to tabs below that):

```
┌───────────────┬──────────────────────────────────┬────────────────────────┐
│ STRUCTURE     │ CONTENT                          │ ASSISTANT              │
│ Strategy   ✓  │ Scripts                v4 · AI   │ Selected: Script 2     │
│ Concepts      │ ┌ Script 1 ─────────── ○ Select ┐│                        │
│ Scripts    ●  │ │ Hook / scenes / CTA            ││ [Regenerate]           │
│ Shot list     │ └────────────────────────────────┘│ [Alternative]          │
│ Deliverables  │ ┌ Script 2 ─────────── ● Selected┐│ [Expand] [Simplify]    │
│ Creator brief │ │ …                    [Edit]    ││ Tone [casual ▾]        │
│ Recruitment   │ └────────────────────────────────┘│ Translate [es ▾]       │
│ Admin         │                                  │                        │
│ Quality  7.8  │                                  │ Instruction:           │
│               │                                  │ [make hook 1 punchier] │
│ Export ▾      │                                  │ [Apply]                │
│               │                                  │ History  v4 v3 v2 v1   │
└───────────────┴──────────────────────────────────┴────────────────────────┘
```

**Current layout:** two panes. The left nav and a section card carry the actions in a toolbar. **[Gap G1]** Move the actions into a right-hand `AssistantPanel`, and add a free-text instruction (`op: "instruct"`, §5.4).

**Behavior:**

- The left nav shows each section with a status dot: empty, generated, edited, approved (✓), or stale (●, an upstream section changed after this one was generated). **[Gap G2: stale tracking]**
- Content renders through `StructuredContent` from the section's Zod schema. Edit mode is a form generated from the same schema. Saving validates with `SECTION_SCHEMAS[key].safeParse` and stores a new version.
- Concepts and scripts are lists of options. Each item has **Select**, and the selection is stored on the campaign (§4, `campaign_selections`). **[Gap G3]**
- Selecting a script marks Shot list, Deliverables and Creator brief stale. Shot list and Creator brief offer "Rebuild from selection".
- Approve locks a section against Regenerate and Alternative, and full regeneration keeps it.
- Every action writes a `campaign_events` row (§4.4). **[Gap G4]**

---

## 4. Data model (Supabase Postgres)

The full SQL is in `supabase/migrations/20261215000000_init.sql`. Summary:

| Table | Key columns | Notes |
|---|---|---|
| `profiles` | `id` → `auth.users.id`, `name`, `avatar_url` | Created by a trigger on sign-up |
| `organizations` | `id`, `name`, `website`, `industry`, `logo_path`, `brand_colors`, `brand_guidelines`, `owner_id` | |
| `organization_members` | `organization_id`, `user_id`, `role` (`owner`, `admin`, `editor`, `viewer`) | PK on both columns |
| `brand_profiles` | `organization_id` (PK), `description`, `audience`, `platforms text[]`, `location`, `typical_budget`, `competitors`, `materials`, `completed_at` | |
| `campaigns` | `id`, `organization_id`, `name`, `status`, `input jsonb`, `wizard_step`, `budget`, `creator_count`, `application_deadline`, `submission_deadline` | `input` holds `CampaignInput` (§5.1) |
| `campaign_sections` | `campaign_id`, `key`, `version`, `content jsonb`, `source`, `approved`, `generated_from jsonb`, `created_by` | Append-only; highest version is current. `generated_from` records the input versions used, for stale detection |
| `campaign_selections` | `campaign_id`, `section_key`, `item_index`, `section_version` | One chosen item per list section (concepts, scripts) |
| `campaign_templates` | `id`, `organization_id`, `name`, `kind` (`campaign`, `section`), `template_data jsonb` | |
| `ai_jobs` | `id`, `organization_id`, `campaign_id`, `job_type`, `input_data`, `output_data`, `status`, `stage`, `progress`, `provider`, `error_message`, token usage columns | |
| `subscriptions` | `organization_id` (PK), `plan`, `credits`, `status`, `stripe_customer_id`, `stripe_subscription_id`, `current_period_end` | Written only by the service role (webhook) |
| `campaign_events` | `id`, `organization_id`, `campaign_id`, `actor_id`, `type`, `section_key`, `payload jsonb`, `created_at` | Signal log (§4.4) |
| `audit_logs` | `organization_id`, `actor_id`, `action`, `resource_type`, `resource_id` | |
| `ugc_models`, `ugc_model_styles`, `campaign_models` | As in the current Prisma schema | Core roster of 100 personas × styles. Brands read; only the service role writes |

### 4.1 Row-level security

- Helper functions `is_member(org uuid)` and `can_edit(org uuid)` are `security definer` and read `organization_members` for `auth.uid()`.
- Every org-owned table has `select using (is_member(organization_id))`, and insert, update and delete `using/with check (can_edit(organization_id))`.
- Child tables (`campaign_sections`, `campaign_selections`, `campaign_events`) check through their campaign's `organization_id`.
- `subscriptions` and `ai_jobs`: members can read, and only the service role writes. The job runner and webhooks use the service-role key on the server only.
- `ugc_models`: anyone signed in can read core models (`is_core and status = 'active'`), and orgs can read their own uploads.

### 4.2 Indexes

`campaigns(organization_id, updated_at desc)`, `campaign_sections(campaign_id, key, version desc)` (unique on all three), `ai_jobs(campaign_id, created_at desc)`, `ai_jobs(organization_id, created_at)`, `campaign_events(organization_id, created_at)`, `campaign_events(type, created_at)`.

### 4.3 Functions

- `save_section(campaign uuid, key text, content jsonb, source text, approved bool, generated_from jsonb) returns campaign_sections`: locks the campaign row, allocates `max(version)+1`, inserts and bumps `campaigns.updated_at`. Called with the caller's role, so RLS applies.
- `current_sections(campaign uuid)`: `distinct on (key)` ordered by version desc.
- `usage_this_month(org uuid)`: generation and action counts, excluding failed jobs.
- `reserve_generation(org uuid) returns jsonb`: atomic allowance-then-credit check. It replaces `reserveGeneration` in `src/lib/plans.ts`, which can over-issue under concurrent requests today.

### 4.4 Signal capture (the data moat)

Section 4 of the roadmap says the long-term advantage is learning which structures get reused, which concepts get selected, which briefs attract creators, and which deliverables get approved. Milestone 1 can capture only the brand-side half of that loop, but it must capture it from day one in a stable shape.

| Event `type` | When | `payload` |
|---|---|---|
| `generation.completed` / `generation.failed` | Pipeline ends | `{ jobId, provider, durationMs, tokens, failedStage? }` |
| `section.edited` | Manual save | `{ version, changedPaths: string[], charsAdded, charsRemoved }` |
| `section.ai_action` | Regenerate, alternative, expand, simplify, tone, translate, instruct | `{ op, arg?, fromVersion, toVersion }` |
| `section.approved` / `section.unapproved` | Toggle | `{ version, editsBeforeApproval }` |
| `item.selected` | Concept or script selected | `{ sectionKey, itemIndex, version, itemTitle, format }` |
| `section.restored` | History restore | `{ fromVersion, toVersion }` |
| `template.saved` / `template.used` | Templates | `{ templateId, kind }` |
| `campaign.exported` | Export | `{ format }` |

`changedPaths` comes from a JSON diff of the old and new content, for example `scripts[1].openingHook`. Edited paths are the strongest signal of where generation falls short. Events are written in the same request as the action. A failed event insert is logged and must not fail the request.

---

## 5. AI generation engine

### 5.1 Contracts

All model output is validated JSON. Each section has a Zod schema in `src/lib/campaign-schema.ts`, and that schema is the single source for:

- the model's output format (`zodOutputFormat(schema)` on `beta.messages.parse`)
- server-side validation of manual edits
- the editor form and the read view
- export rendering (`src/lib/render.ts`)

Section keys and order: `strategy`, `brief`, `concepts`, `scripts`, `shotList`, `deliverables`, `marketing`, `admin`, `quality`.

Schema rules:

- Every field is required. Use empty strings or empty arrays rather than optional fields, so forms and renderers never branch on `undefined`.
- Counts are set in the prompt, not the schema (5 concepts, 3 scripts, 5 alternative hooks). A wrong count is a quality issue, not a parse failure.
- Every stored section has a `schemaVersion`. To change a schema incompatibly, bump `SECTION_SCHEMA_VERSION` and add a migration in `src/lib/section-versions.ts`; old rows are upgraded when read.

This is the seam the roadmap asks for. The P1 marketplace reads `brief`, `deliverables` and `marketing` as typed objects to build a creator listing. It does not re-parse prose.

### 5.2 Pipeline

`runGeneration(jobId)` in `src/lib/ai/pipeline.ts` runs eleven stages in sequence. Each stage is one structured call, and its result is saved immediately, so a failure keeps earlier work:

| # | Stage | Output | Effort | Context it receives |
|---|---|---|---|---|
| 1 | analyze | `Analysis` (internal) | low | Input |
| 2 | audience | `Audience` (internal) | low | Input + 1 |
| 3 | strategy | `strategy` | medium | Input + 1, 2 |
| 4 | concepts | `concepts` | medium | + strategy |
| 5 | scripts | `scripts` | medium | + concepts |
| 6 | shotList | `shotList` | medium | + scripts |
| 7 | deliverables | `deliverables` | medium | + all above |
| 8 | quality | `quality` | medium | + all above |
| 9 | brief | `brief` | medium | + quality flags |
| 10 | marketing | `marketing` | medium | + brief |
| 11 | admin | `admin` | medium | + brief |

Approved sections are skipped and fed forward as fixed context.

Stages 6, 7 and 9 receive only the selected script and its concept, under `## Selected script (build around this)`, not all three scripts. Until a brand picks one, the first script is used. Each of those sections stores a fingerprint of the script it was built from (`generatedFrom`); it is stale when that differs from the current pick. Regenerating the scripts clears the pick. Only scripts can be selected: picking a concept would have no effect on later stages.

### 5.3 Prompt architecture

```
system:  SYSTEM_BASE                          ← byte-stable, shared by every call (cacheable)
user:    ## Brand … ## Product … ## Audience  ← describeInput(input, brand), stable within a campaign
         ## Work produced so far              ← JSON of prior sections, ordered by SECTION_ORDER
         ## Selected script                   ← [G3]
         ## Task                              ← STAGE_TASKS[key] or opInstruction(op, arg)
```

- `SYSTEM_BASE` holds voice rules and the trust and compliance rules: no fabricated testimonials or results, no unsupported claims, required disclosure, licensed rather than transferred footage, music rights. It must not contain timestamps or IDs.
- **No prompt caching between stages (G6, dropped 2026-12-20).** Changing `output_config.format` invalidates the prompt cache, and every stage has its own schema, so breakpoints would add cache-write cost and never be read. Revisit only if stages move to one shared schema.
- Every call checks `stop_reason` in this order: `refusal` (after fallback) → `max_tokens` → `parsed_output === null`. Each maps to a user-readable `ProviderError` (already implemented).
- Each job row records the Claude tokens it spent (`inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`), including failed jobs and refused calls. Video jobs don't record their one script call yet.

### 5.4 Section actions

`POST /api/campaigns/:id/sections/:key/ai` with `op` set to one of `regenerate`, `alternative`, `expand`, `simplify`, `tone`, `translate`, or **`instruct` [G1]**.

- `instruct` takes `arg` (≤ 500 characters, free text such as "make hook 1 punchier"). The prompt wraps it as an editing request on the current section and keeps the schema. The user text goes inside a delimited block. It cannot override `SYSTEM_BASE`, because the compliance rules state they take precedence.
- Context includes the approved sections, plus the strategy and the selected script.
- Regenerate and alternative are refused with 409 when the section is approved.

### 5.5 Offline provider

`MockProvider` returns deterministic template content for every section, so the product works with no key, in development and CI. `tone`, `translate` and `instruct` need Claude and return a clear error offline.

---

## 6. API contracts

All routes are JSON. Errors return `{ "error": string }` with a status code. `401` means not signed in, `403` means the role can't write, `402` means a plan limit was reached, `409` means a conflict (a job is running or the section is approved), and `429` means rate limited.

| Method & path | Body | 200 response | Errors |
|---|---|---|---|
| `POST /api/auth/signup` | `{ name, email, password, business }` | `{ ok, next: "/onboarding" }` | 400, 409, 429 |
| `POST /api/auth/signin` | `{ email, password }` | `{ ok, next }` | 400, 401, 429 |
| `POST /api/auth/signout` | – | `{ ok }` | |
| `PUT /api/onboarding` | Brand profile fields | `{ ok, next: "/dashboard" }` | 400 |
| `POST /api/campaigns` | `{ templateId? , duplicateOf? }` | `{ id, next: "/campaigns/:id/setup" }` | 402, 404 |
| `GET /api/campaigns/:id` | – | Campaign row | 404 |
| `PATCH /api/campaigns/:id` | `{ input?, wizardStep?, status? }` (autosave) | `{ ok, updatedAt }` | 400 (status not manual) |
| `DELETE /api/campaigns/:id` | – | `{ ok }` | 404 |
| `POST /api/campaigns/:id/generate` | – | `{ jobId, alreadyRunning? }` | 400 (missing fields), 402, 429 |
| `GET /api/jobs/:id` | – | `{ id, status, stage, stageLabel, progress, error, provider, jobType }` | 404 |
| `PUT /api/campaigns/:id/sections/:key` | `{ content }` | `{ ok, version }` | 400 (schema mismatch) |
| `PATCH /api/campaigns/:id/sections/:key` | `{ approved: boolean }` | `{ ok, approved }` | 404 |
| `POST /api/campaigns/:id/sections/:key/ai` | `{ op, arg? }` | `{ jobId }` | 402, 409, 429 |
| `GET /api/campaigns/:id/sections/:key/history` | – | `{ versions: [{ version, source, createdAt, content, approved }] }` (last 30) | 404 |
| `POST /api/campaigns/:id/sections/:key/history` | `{ version }` | `{ ok, version }` (restore as new version) | 404 |
| **`PUT /api/campaigns/:id/selections/:key` [G3]** | `{ itemIndex, version }` | `{ ok, stale: SectionKey[] }` | 400 (key not `concepts` or `scripts`, index out of range), 409 (version not current) |
| **`POST /api/campaigns/:id/rebuild` [G3]** | `{ keys: SectionKey[] }` | `{ jobId }`: regenerates the listed stale sections from the selection | 402, 409 |
| `GET /api/campaigns/:id/export?format=md\|json` | – | File download | 404 |
| **`GET /api/campaigns/:id/export?format=pdf` [G8]** | – | `application/pdf` | 404 |
| `POST /api/templates` | `{ campaignId, sectionKey?, name? }` | `{ id }` | 402, 404 |
| `DELETE /api/templates/:id` | – | `{ ok }` | 404 |
| `POST /api/billing` | `{ plan? , addCredits? }` (development only) | `{ ok }` | 403, 501 in production |
| **`POST /api/billing/checkout` [G9]** | `{ plan }` or `{ creditPack: true }` | `{ url }` (Stripe Checkout) | 403 |
| **`POST /api/webhooks/stripe` [G9]** | Stripe event | `200` | 400 (bad signature) |

---

## 7. Component hierarchy

```
app/layout.tsx
├─ page.tsx (landing) ─ SiteHeader
├─ signup|signin/page.tsx ─ Logo, AuthForm ─ Field
├─ onboarding/page.tsx ─ BrandProfileForm ─ Field
├─ campaigns/[id]/print/page.tsx ─ StructuredContent, PrintOnLoad
└─ (app)/layout.tsx ─ Logo, AppNav
   ├─ dashboard/page.tsx
   ├─ campaigns/page.tsx
   ├─ campaigns/new/page.tsx ─ NewCampaignActions
   ├─ campaigns/[id]/setup/page.tsx ─ CampaignWizard ─ Field, GenerationProgress
   ├─ campaigns/[id]/page.tsx ─ CampaignWorkspace
   │    ├─ SectionNav            [G1: extract from CampaignWorkspace; status dots, stale markers]
   │    ├─ SectionPanel ─ StructuredContent (view | edit form)
   │    │    └─ SelectableItem   [G3: Select control on concepts and scripts]
   │    ├─ AssistantPanel        [G1: AI actions, instruct box, history, approve]
   │    └─ GenerationProgress
   ├─ templates/page.tsx ─ NewCampaignActions
   ├─ billing/page.tsx ─ BillingActions
   └─ settings/page.tsx ─ BrandProfileForm
```

Client components talk to the API only through `src/components/api.ts`. No component calls Supabase or Claude directly.

---

## 8. Security and limits

- Every query is scoped to the caller's organization: `findCampaign(orgId, id)` today, RLS after the swap. Both stay in place after the swap (defense in depth).
- Roles: viewers are read-only (`canEdit`). Billing is limited to owners and admins.
- Rate limits: 10 generations per org per hour, 30 AI actions per user per 10 minutes, 10 sign-ups per IP per hour. These are in-memory today. Move them to Postgres or Redis before running more than one instance.
- Prompt injection: wizard fields and `instruct` text are user data inside delimited sections. `SYSTEM_BASE` is the only instruction channel. Output is schema-constrained and rendered as text, never HTML.
- Secrets: `ANTHROPIC_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `STRIPE_SECRET_KEY` are server-only, enforced with the `server-only` import. Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` reach the browser.

---

## 9. Acceptance tests

Run in CI against the offline provider (`AI_PROVIDER=mock`). Tests marked ★ also run nightly against Claude.

**Auth and onboarding**
1. Signing up creates a user, an organization, an owner membership and a free subscription, then lands on `/onboarding`.
2. Any `(app)` route without a session redirects to `/signin?next=<route>`. After sign-in the user returns to it.
3. A user with an incomplete brand profile is redirected to `/onboarding`.
4. A user in org A gets 404 on org B's campaign, section, job, template and export URLs.

**Wizard**

5. Changing a field autosaves within 1.5 s. After a reload, all values and the current step are restored.
6. Generate is blocked, with a list of the missing required fields, until `missingRequired()` is empty.
7. A new campaign is prefilled from the brand profile (platforms, audience).

**Generation**

8. ★ A full generation produces all nine sections. Each passes `SECTION_SCHEMAS[key].parse`.
9. ★ There are exactly 5 concepts, 3 scripts and 5 alternative hooks.
10. Double-clicking Generate creates one job. The second request returns `alreadyRunning: true`.
11. A failure at the `scripts` stage keeps strategy and concepts, sets the job to `failed` with a readable error, does not count against the allowance, and refunds a spent credit.
12. Approved sections are byte-identical after a full regeneration.
13. ★ The quality section scores all 8 criteria. Any input with an unsupported claim ("cures acne") produces a compliance flag, and that claim appears in `brief.prohibitedClaims`.
14. A job left `running` for more than 15 minutes is marked failed on the next request.

**Editor**

15. A manual edit that breaks the schema returns 400 and stores nothing. A valid edit creates version n+1 with `source: "manual"`.
16. Regenerate on an approved section returns 409.
17. History shows up to 30 versions. Restoring v2 creates a new version with v2's content.
18. [G3] Selecting script 2 marks shotList, deliverables and brief stale. A rebuild produces a brief whose talking points come from script 2.
19. [G1] ★ `instruct` with "make the first hook a question" changes `scripts[0].openingHook` to a question and keeps every other field schema-valid.
20. [G4] Each action in §4.4 writes exactly one `campaign_events` row with the documented payload.

**Export, templates, billing**

21. The Markdown and JSON exports contain every generated section. JSON round-trips through the schemas.
22. [G8] The PDF export returns a valid PDF with one titled section for each generated section.
23. Save as template followed by Use template creates a new campaign with identical input and sections. The source campaign is unchanged.
24. With the free plan's 2 generations used and no credits, the next generation returns 402. Adding a credit allows exactly one more.
25. A viewer gets 403 on every write route.
26. [G9] A Stripe `checkout.session.completed` webhook with a valid signature upgrades the plan. One with an invalid signature returns 400 and changes nothing.

**Accessibility and performance**

27. Every screen passes axe with no serious violations. The wizard and editor can be fully operated by keyboard.
28. The landing page LCP is under 2.0 s on a mid-tier mobile profile. Opening the editor shell takes under 300 ms, with content streaming in after.

Test tooling to add **[Gap G10]**: Vitest for schema, prompt and plan logic (tests 6, 9, 15, 24), and Playwright for the flows, with a seeded test organization.

---

## 10. Gap list and order of work

| # | Gap | Size | Depends on |
|---|---|---|---|
| G10 | Vitest and Playwright harness, plus the acceptance tests for current behavior (1–17, 21, 23–25). **Vitest part done 2026-12-15** ([tests/README.md](../tests/README.md)): 73 tests cover 1, 4, 6, 8–12, 14–17, 21, 23–25; ★ 8, 9, 13 run live with `RUN_CLAUDE_TESTS=1`. Playwright (2, 3, 5, 7, 27, 28) still to do | M | none |
| G5 | **Done 2026-12-20.** `schemaVersion` on stored sections, plus a migration hook | S | none |
| G6 | **Dropped 2026-12-20.** Caching can't hit across stages with different schemas (§5.3) | – | – |
| G7 | **Done 2026-12-20.** Token usage on jobs | S | none |
| G3 | **Done 2026-12-20 for scripts.** Item selection, stale tracking, rebuild from selection; brief built from the selected script | M | G5 |
| G2 | Stale markers in the editor nav. **Done for script changes**; other upstream edits (e.g. strategy) aren't tracked | S | G3 |
| G1 | Three-pane editor, `AssistantPanel`, `instruct` op | M | G3 |
| G4 | `campaign_events` signal capture | S | G3 (for `item.selected`) |
| G8 | Server-rendered PDF (`@react-pdf/renderer` on the Node runtime, stored in Supabase Storage `exports/`) | M | none |
| SB | Supabase migration (§2.1): schema, RLS, Auth, Storage, data modules, seed | L | G10 (tests guard the swap) |
| G9 | Stripe Checkout and webhooks | M | SB |

Recommended order: G10 → G5/G6/G7 → G3 → G2/G1/G4 → SB → G8 → G9. Tests come first because the Supabase swap rewrites every data module, and the suite is what shows nothing regressed.
