-- Creator marketplace: paid briefs, applications (human creators and AI roster models), escrow ledger,
-- agent API keys. Mirrors the Prisma models in prisma/schema.prisma. Money is integer US cents.
-- Brands pay price + fee; creators receive the full price. Money-moving writes go through the server
-- (service role), so most tables are read-only to clients under RLS.

create table public.creator_profiles (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null unique references auth.users (id) on delete cascade,
  handle            text not null unique check (handle ~ '^[a-z0-9-]{1,40}$'),
  display_name      text not null,
  headline          text not null default '',
  bio               text not null default '',
  location          text not null default '',
  country           text not null default '',
  remote            boolean not null default true,
  niches            text[] not null default '{}',
  platforms         text[] not null default '{}',
  languages         text[] not null default '{}',
  portfolio         text[] not null default '{}',
  avatar_url        text,
  rate_cents        integer not null default 0 check (rate_cents between 0 and 1000000),
  accepting_work    boolean not null default true,
  verified_at       timestamptz,
  stripe_account_id text,
  payouts_enabled   boolean not null default false,
  rating_sum        integer not null default 0,
  rating_count      integer not null default 0,
  last_active_at    timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index creator_profiles_active_idx on public.creator_profiles (accepting_work, last_active_at desc);

create table public.briefs (
  id                   uuid primary key default gen_random_uuid(),
  campaign_id          uuid not null unique references public.campaigns (id) on delete cascade,
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  title                text not null,
  summary              text not null default '',
  deliverables         text[] not null default '{}',
  platforms            text[] not null default '{}',
  niches               text[] not null default '{}',
  price_cents          integer not null check (price_cents between 1000 and 1000000),
  slots                integer not null check (slots between 1 and 200),
  fee_bps              integer not null check (fee_bps between 0 and 5000),
  open_to              text not null default 'all' check (open_to in ('all', 'human', 'ai')),
  status               text not null default 'draft' check (status in ('draft', 'pending_approval', 'open', 'closed', 'cancelled')),
  created_via          text not null default 'app' check (created_via in ('app', 'api')),
  application_deadline timestamptz,
  submission_deadline  timestamptz,
  published_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index briefs_open_idx on public.briefs (status, published_at desc);
create index briefs_org_idx on public.briefs (organization_id);

create table public.applications (
  id                          uuid primary key default gen_random_uuid(),
  brief_id                    uuid not null references public.briefs (id) on delete cascade,
  kind                        text not null check (kind in ('human', 'ai')),
  creator_id                  uuid references public.creator_profiles (id) on delete cascade,
  model_id                    uuid references public.ugc_models (id) on delete cascade,
  style                       text,
  pitch                       text not null default '',
  status                      text not null default 'applied' check (status in ('applied', 'accepted', 'rejected', 'withdrawn')),
  hire_status                 text check (hire_status in ('awaiting_funding', 'funded', 'submitted', 'revision_requested', 'approved', 'released', 'refunded', 'disputed')),
  amount_cents                integer not null check (amount_cents >= 0),
  fee_cents                   integer not null check (fee_cents >= 0),
  checkout_ref                text,
  charge_ref                  text,
  transfer_ref                text,
  video_job_id                uuid references public.ai_jobs (id) on delete set null,
  revisions                   integer not null default 0 check (revisions between 0 and 2),
  release_requested_by_agent  boolean not null default false,
  dispute_reason              text,
  rating                      integer check (rating between 1 and 5),
  accepted_at timestamptz, funded_at timestamptz, approved_at timestamptz, released_at timestamptz,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  -- A human applicant has a creator; an AI applicant has a roster model and a style.
  constraint applicant_kind check (
    (kind = 'human' and creator_id is not null and model_id is null) or
    (kind = 'ai' and model_id is not null and style is not null and creator_id is null)),
  unique (brief_id, creator_id),
  unique (brief_id, model_id, style)
);
create index applications_creator_idx on public.applications (creator_id);

create table public.submissions (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  video_url      text not null,
  note           text not null default '',
  decision       text check (decision in ('approved', 'revision')),
  feedback       text,
  decided_at     timestamptz,
  created_at     timestamptz not null default now()
);
create index submissions_app_idx on public.submissions (application_id, created_at);

create table public.ledger_entries (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  application_id  uuid not null references public.applications (id) on delete cascade,
  kind            text not null check (kind in ('charge', 'transfer', 'refund', 'platform_revenue')),
  amount_cents    integer not null check (amount_cents >= 0),
  ref             text,
  simulated       boolean not null default false,
  created_at      timestamptz not null default now()
);
create index ledger_org_idx on public.ledger_entries (organization_id, created_at desc);
create index ledger_app_idx on public.ledger_entries (application_id);

create table public.api_keys (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by      uuid not null references auth.users (id),
  name            text not null,
  prefix          text not null,
  hash            text not null unique, -- sha256 of the key; the key itself is never stored
  last_used_at    timestamptz,
  revoked_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index api_keys_org_idx on public.api_keys (organization_id);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.creator_profiles enable row level security;
alter table public.briefs           enable row level security;
alter table public.applications     enable row level security;
alter table public.submissions      enable row level security;
alter table public.ledger_entries   enable row level security;
alter table public.api_keys         enable row level security;

create function public.my_creator_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from creator_profiles where user_id = auth.uid();
$$;

-- Profiles are a public directory. Creators edit their own, except money/trust columns (server only).
create policy creator_profiles_public on public.creator_profiles for select using (true);
create policy creator_profiles_self on public.creator_profiles for update using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update (verified_at, stripe_account_id, payouts_enabled, rating_sum, rating_count) on public.creator_profiles from authenticated;

-- Briefs: open/closed listings are public; the org sees and edits its own (publishing goes through the server).
create policy briefs_public on public.briefs for select using (status in ('open', 'closed'));
create policy briefs_org_read on public.briefs for select using (is_member(organization_id));
create policy briefs_org_write on public.briefs for update using (can_edit(organization_id) and status in ('draft', 'pending_approval'))
  with check (can_edit(organization_id) and status in ('draft', 'pending_approval'));

-- Applications: the brief's org and the applicant can read; all writes go through the server.
create policy applications_org_read on public.applications for select using (
  exists (select 1 from briefs b where b.id = brief_id and is_member(b.organization_id)));
create policy applications_creator_read on public.applications for select using (creator_id = my_creator_id());

create policy submissions_read on public.submissions for select using (
  exists (select 1 from applications a join briefs b on b.id = a.brief_id
          where a.id = application_id and (is_member(b.organization_id) or a.creator_id = my_creator_id())));

create policy ledger_read on public.ledger_entries for select using (is_admin(organization_id));
create policy api_keys_read on public.api_keys for select using (is_admin(organization_id));
