# UGC Market for Jira & Confluence

An Atlassian Forge app built for Codegeist 2026. Teams already write down product context in Confluence specs and Jira epics. This app turns that context into paid briefs for UGC video creators on UGC Market, then tracks the creators and their videos back in Jira and Confluence.

| Module | What it does |
|---|---|
| **Rovo agent**: UGC Campaign Agent | Chat: "draft a UGC brief from this page", "find TikTok creators under $300", "how are my briefs doing?", "create Jira tasks for the hires". 7 actions. |
| **Confluence macro**: UGC brief | Insert it on a spec or launch page. One click drafts a brief from the page; the macro then shows applicants (human and labelled AI), hires, videos and review buttons. |
| **Jira issue panel**: UGC creators | The same flow on an epic or issue, plus **Create hire tasks** (one Jira task per hired creator, linked to the issue) and a comment carrying the approval link. |
| **Settings** (Jira admin page, Confluence global settings) | UGC Market URL and API key. The key is stored as a Forge secret and the connection is tested before saving. |

**Human in the loop:** the app and the agent can draft briefs, hire applicants, request revisions and recommend approval. Publishing a brief, paying into escrow and releasing money always wait for an account owner in UGC Market; the UGC Market API enforces this server-side.

## How it works

```
Confluence page / Jira issue ──(asUser read, page restrictions apply)──▶ Forge function
   ──▶ UGC Market  POST /api/v1/briefs/from-document   (Claude extracts title, product, audience,
                                                         deliverables, platforms, price, slots)
   ◀── brief_id + approval_url   → link saved in Forge KVS, Jira comment added
Macro / panel / Rovo ──▶ GET /api/v1/briefs/:id, POST /api/v1/applications/:id
Hire tasks ──▶ POST /rest/api/3/issue (one per accepted creator, idempotent via KVS)
```

Code: [src/index.js](src/index.js) (resolvers and Rovo action handlers), [src/lib/service.js](src/lib/service.js) (shared flows), [src/lib/atlassian.js](src/lib/atlassian.js) (Confluence/Jira REST calls), [src/lib/ugc.js](src/lib/ugc.js) (UGC Market client), [src/frontend/](src/frontend/) (UI Kit), [src/prompts/prompt.md](src/prompts/prompt.md) (agent prompt).

## Set up and deploy

UGC Market runs at https://ugc-market-app-production.up.railway.app (Railway project `ugc-market`), and [manifest.yml](manifest.yml) already points there.

1. Sign up there, finish onboarding, then Settings → Agent access → create a key (`ugcm_…`).
The Forge app is registered (Developer Space "UGC Market") and deployed to production. To redeploy or install elsewhere:

2. Create an Atlassian API token at https://id.atlassian.com/manage-profile/security/api-tokens. Then, with Node 24 (Forge CLI 16 rejects Node 22.23.2):
   ```bash
   cd forge && npm install
   alias forge='npx -y node@24 node_modules/@forge/cli/out/bin/cli.js'
   forge login
   forge lint
   forge deploy -e production
   forge install -d -e production -p Jira         # -d = the Atlassian demo site; or -s <you>.atlassian.net
   forge install -d -e production -p Confluence
   ```
3. **Default connection (already set):** the app reads the encrypted Forge variables `UGC_BASE_URL` and `UGC_API_KEY`, which point to a shared demo account on the live server ("Lumen Skin Co (demo)"). So any fresh install works with no setup, including a judge's. To change the key: `echo -n ugcm_… | forge variables set -e production --encrypt --read-secret-value --non-interactive UGC_API_KEY`, then `forge deploy -e production`.
   To use a different account on one site: Jira **Apps → Manage apps → UGC Market**, Confluence **Settings → UGC Market**. Paste the URL and key, then **Save and test**. Saved site settings take priority over the default.
4. For judges: turn on sharing and copy the install link in the [developer console](https://developer.atlassian.com/console/myapps/ae7de4c4-5bff-4677-88bd-ec07c07ac28f/manage/distribution).

**The live server uses Neon Postgres** (`DATABASE_URL` on Railway). Uploads and videos stay on the `/data` volume, which also keeps the old SQLite database as a backup.

To update the server, run this from the repo root. Always pass the project: the CLI may be linked to a different one.

```bash
railway up --ci -p 736a5f89-c8a5-4f92-ba31-5d97b5d19b82 -s ugc-market-app -e production
```

Tests: `npm test` (text/ADF helpers). Backend tests for `/api/v1/briefs/from-document` live in the main repo (`tests/api/marketplace.test.ts`).

## Codegeist submission checklist (deadline Dec 22, 2026, 12:00 PT)

- [x] Public UGC Market URL
- [ ] `ANTHROPIC_API_KEY` set on Railway (without it a simple offline extractor is used, not Claude)
- [x] Registered and deployed to production
- [x] Installed on the demo site, one-atlas-q8w2b.atlassian.net (Jira and Confluence)
- [x] Connected: default demo account via Forge variables (works on any install); live API checked with the key
- [ ] Install link for judges (Developer Console → Distribution)
- [ ] Demo video **under 5 minutes** on YouTube (script below)
- [ ] Devpost: category (software teams or business teams), and the Rovo agent bonus

### Demo script (~3 min)

The demo site already has the sample content: the [Glow Serum launch page](https://one-atlas-q8w2b.atlassian.net/wiki/spaces/MAR/pages/3407873/Glow+Serum+launch) and the Jira issue [MC-62](https://one-atlas-q8w2b.atlassian.net/browse/MC-62). Each one drafts its own brief.

1. Show the Confluence page. Insert the **UGC brief** macro and click **Draft UGC brief**. The brief appears: $300 per creator, 3 slots, "Waiting for your approval".
2. Open MC-62 and its **UGC creators** panel. Click **Draft UGC brief** there too, and show the comment it adds with the approval link.
3. Follow the link, approve the brief in UGC Market, and show AI roster models applying automatically.
4. Back on MC-62, refresh: applicants appear with AI labels. Click **Hire** on two of them, then **Create hire tasks**, and show the new linked tasks.
5. In Rovo, ask the **UGC Campaign Agent** "How are my UGC briefs doing?", then "Find AI skincare creators for TikTok". Point out that it never pays or publishes on its own.

Hires stop at "Awaiting payment" on the live server until `STRIPE_SECRET_KEY` (a test-mode key is fine) and `STRIPE_WEBHOOK_SECRET` are set, so leave video delivery and revisions out of the demo unless you add them.
