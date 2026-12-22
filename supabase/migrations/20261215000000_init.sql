-- UGC Market: initial Supabase schema (Milestone 1). See docs/SPEC.md §4.
-- Not yet used by the app, which still runs on Prisma/SQLite; this is the target of the swap in §2.1.


-- ---------------------------------------------------------------------------
-- Identity and tenancy
-- ---------------------------------------------------------------------------

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  name       text not null default '',
  avatar_url text,
  created_at timestamptz not null default now()
);

create table public.organizations (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  website          text,
  industry         text,
  logo_path        text,
  brand_colors     text,
  brand_guidelines text,
  owner_id         uuid not null references auth.users (id),
  created_at       timestamptz not null default now()
);

create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  role            text not null default 'owner' check (role in ('owner', 'admin', 'editor', 'viewer')),
  created_at      timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index organization_members_user_idx on public.organization_members (user_id);

create table public.brand_profiles (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  description     text not null default '',
  audience        text not null default '',
  products        text,
  social_links    text,
  platforms       text[] not null default '{}',
  location        text,
  typical_budget  text,
  competitors     text,
  materials       text,
  completed_at    timestamptz
);

-- Membership helpers. security definer so policies on organization_members don't recurse.
create function public.is_member(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organization_members where organization_id = org and user_id = auth.uid());
$$;

create function public.can_edit(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from organization_members
    where organization_id = org and user_id = auth.uid() and role in ('owner', 'admin', 'editor')
  );
$$;

create function public.is_admin(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from organization_members
    where organization_id = org and user_id = auth.uid() and role in ('owner', 'admin')
  );
$$;

-- ---------------------------------------------------------------------------
-- Campaigns
-- ---------------------------------------------------------------------------

create table public.campaigns (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  name                 text not null default 'Untitled campaign',
  status               text not null default 'draft' check (status in (
                         'draft', 'generated', 'ready_to_publish', 'published', 'recruiting', 'creator_selection',
                         'in_production', 'review', 'revision_requested', 'completed', 'cancelled', 'archived')),
  input                jsonb not null default '{}'::jsonb,
  wizard_step          smallint not null default 1 check (wizard_step between 1 and 6),
  budget               numeric(12, 2),
  creator_count        integer,
  application_deadline date,
  submission_deadline  date,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index campaigns_org_updated_idx on public.campaigns (organization_id, updated_at desc);

create table public.campaign_sections (
  id             uuid primary key default gen_random_uuid(),
  campaign_id    uuid not null references public.campaigns (id) on delete cascade,
  key            text not null check (key in
                   ('strategy', 'brief', 'concepts', 'scripts', 'shotList', 'deliverables', 'marketing', 'admin', 'quality')),
  version        integer not null,
  schema_version smallint not null default 1,
  content        jsonb not null,
  source         text not null check (source in
                   ('ai', 'manual', 'regenerate', 'alternative', 'expand', 'simplify', 'tone', 'translate',
                    'instruct', 'rebuild', 'restore', 'template')),
  approved       boolean not null default false,
  generated_from jsonb not null default '{}'::jsonb, -- {sectionKey: version, selection: {...}} used for stale detection
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (campaign_id, key, version)
);
create index campaign_sections_current_idx on public.campaign_sections (campaign_id, key, version desc);

create table public.campaign_selections (
  campaign_id     uuid not null references public.campaigns (id) on delete cascade,
  section_key     text not null check (section_key in ('concepts', 'scripts')),
  item_index      integer not null check (item_index >= 0),
  item_title      text not null, -- finds the item again after an edit reorders the list
  section_version integer not null,
  selected_by     uuid references auth.users (id) on delete set null,
  selected_at     timestamptz not null default now(),
  primary key (campaign_id, section_key)
);

create table public.campaign_templates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null check (char_length(name) <= 120),
  kind            text not null default 'campaign' check (kind in ('campaign', 'section')),
  template_data   jsonb not null,
  created_at      timestamptz not null default now()
);
create index campaign_templates_org_idx on public.campaign_templates (organization_id, created_at desc);

create table public.ai_jobs (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  campaign_id         uuid not null references public.campaigns (id) on delete cascade,
  job_type            text not null check (job_type in ('generate', 'section', 'rebuild')),
  input_data          jsonb not null default '{}'::jsonb,
  output_data         jsonb not null default '{}'::jsonb,
  status              text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed')),
  stage               text,
  progress            smallint not null default 0,
  provider            text,
  error_message       text,
  input_tokens        integer not null default 0,
  output_tokens       integer not null default 0,
  cache_read_tokens   integer not null default 0,
  cache_write_tokens  integer not null default 0,
  created_at          timestamptz not null default now(),
  finished_at         timestamptz
);
create index ai_jobs_campaign_idx on public.ai_jobs (campaign_id, created_at desc);
create index ai_jobs_org_idx on public.ai_jobs (organization_id, created_at);
-- At most one active job per campaign (replaces the read-then-insert check in the route handlers).
create unique index ai_jobs_one_active_per_campaign on public.ai_jobs (campaign_id) where status in ('queued', 'running');

-- ---------------------------------------------------------------------------
-- Billing
-- ---------------------------------------------------------------------------

create table public.subscriptions (
  organization_id        uuid primary key references public.organizations (id) on delete cascade,
  plan                   text not null default 'free' check (plan in ('free', 'starter', 'growth', 'agency')),
  credits                integer not null default 0 check (credits >= 0),
  status                 text not null default 'active',
  stripe_customer_id     text unique,
  stripe_subscription_id text unique,
  current_period_end     timestamptz
);

create table public.plan_limits (
  plan                  text primary key,
  generations_per_month integer not null,
  ai_actions_per_month  integer not null,
  templates             integer not null
);
insert into public.plan_limits values
  ('free', 2, 20, 2),
  ('starter', 15, 200, 25),
  ('growth', 60, 1000, 200),
  ('agency', 250, 5000, 1000);

-- ---------------------------------------------------------------------------
-- Signals and audit
-- ---------------------------------------------------------------------------

create table public.campaign_events (
  id              bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id     uuid references public.campaigns (id) on delete set null,
  actor_id        uuid references auth.users (id) on delete set null,
  type            text not null,
  section_key     text,
  payload         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);
create index campaign_events_org_idx on public.campaign_events (organization_id, created_at);
create index campaign_events_type_idx on public.campaign_events (type, created_at);

create table public.audit_logs (
  id              bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_id        uuid references auth.users (id) on delete set null,
  action          text not null,
  resource_type   text not null,
  resource_id     text,
  created_at      timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs (organization_id, created_at desc);

-- ---------------------------------------------------------------------------
-- UGC model roster (core 100 personas x every visual style; org uploads later)
-- ---------------------------------------------------------------------------

create table public.ugc_models (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,
  name         text not null,
  is_core      boolean not null default false,
  core_rank    integer unique check (core_rank between 1 and 100),
  owner_org_id uuid references public.organizations (id) on delete cascade,
  origin       text not null default 'synthetic' check (origin in ('synthetic', 'real_person')),
  consent_ref  text,
  status       text not null default 'draft' check (status in ('draft', 'active', 'paused', 'retired')),
  bio          text not null,
  age_range    text not null,
  look         text not null,
  voice        text,
  languages    text[] not null default '{}',
  niches       text[] not null default '{}',
  platforms    text[] not null default '{}',
  tone         text[] not null default '{}',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- A real person's likeness can't be activated without consent on file.
  constraint real_person_needs_consent check (origin <> 'real_person' or status = 'draft' or consent_ref is not null),
  -- Core models are platform-owned; uploads belong to an org.
  constraint core_xor_owner check ((is_core and owner_org_id is null) or (not is_core and owner_org_id is not null))
);
create index ugc_models_core_idx on public.ugc_models (is_core, status);
create index ugc_models_owner_idx on public.ugc_models (owner_org_id);

create table public.ugc_model_styles (
  id          uuid primary key default gen_random_uuid(),
  model_id    uuid not null references public.ugc_models (id) on delete cascade,
  style       text not null check (style in
                ('realistic', 'cartoon', 'anime', '3d_animated', 'illustrated', 'claymation', 'pixel_art')),
  status      text not null default 'pending' check (status in ('pending', 'generating', 'ready', 'failed')),
  preview_url text,
  assets      jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (model_id, style)
);

create table public.campaign_models (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  model_id    uuid not null references public.ugc_models (id) on delete cascade,
  style       text not null,
  source      text not null check (source in ('brand_pick', 'ai_recommended', 'applied')),
  status      text not null default 'proposed' check (status in ('proposed', 'booked', 'declined', 'removed')),
  reason      text,
  created_at  timestamptz not null default now(),
  unique (campaign_id, model_id, style)
);
create index campaign_models_model_idx on public.campaign_models (model_id);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- New auth user -> profile row.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, name) values (new.id, coalesce(new.raw_user_meta_data ->> 'name', ''));
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Create an organization with the caller as owner and a free subscription (called after sign-up).
create function public.create_organization(org_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  org uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into organizations (name, owner_id) values (org_name, auth.uid()) returning id into org;
  insert into organization_members (organization_id, user_id, role) values (org, auth.uid(), 'owner');
  insert into subscriptions (organization_id) values (org);
  return org;
end;
$$;

-- Append a section version atomically. Runs as the caller, so RLS on campaign_sections applies.
create function public.save_section(
  p_campaign uuid, p_key text, p_content jsonb, p_source text,
  p_approved boolean default false, p_generated_from jsonb default '{}'::jsonb
) returns public.campaign_sections
language plpgsql security invoker set search_path = public as $$
declare
  next_version integer;
  row campaign_sections;
begin
  perform 1 from campaigns where id = p_campaign for update;
  if not found then raise exception 'campaign not found'; end if;
  select coalesce(max(version), 0) + 1 into next_version from campaign_sections where campaign_id = p_campaign and key = p_key;
  insert into campaign_sections (campaign_id, key, version, content, source, approved, generated_from, created_by)
    values (p_campaign, p_key, next_version, p_content, p_source, p_approved, p_generated_from, auth.uid())
    returning * into row;
  update campaigns set updated_at = now() where id = p_campaign;
  return row;
end;
$$;

create view public.current_sections with (security_invoker = true) as
  select distinct on (campaign_id, key) *
  from public.campaign_sections
  order by campaign_id, key, version desc;

create function public.usage_this_month(org uuid) returns table (generations integer, actions integer)
language sql stable security invoker set search_path = public as $$
  select
    count(*) filter (where job_type = 'generate')::int,
    count(*) filter (where job_type in ('section', 'rebuild'))::int
  from ai_jobs
  where organization_id = org
    and status <> 'failed'
    and created_at >= date_trunc('month', now());
$$;

-- Reserve one full generation: monthly allowance first, then a purchased credit. Atomic per org.
create function public.reserve_generation(org uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  sub subscriptions;
  lim plan_limits;
  used integer;
begin
  if not can_edit(org) then raise exception 'forbidden'; end if;
  select * into sub from subscriptions where organization_id = org for update;
  if not found then
    insert into subscriptions (organization_id) values (org) returning * into sub;
  end if;
  select * into lim from plan_limits where plan = sub.plan;
  select generations into used from usage_this_month(org);
  if used < lim.generations_per_month then
    return jsonb_build_object('ok', true, 'usedCredit', false);
  end if;
  if sub.credits > 0 then
    update subscriptions set credits = credits - 1 where organization_id = org;
    return jsonb_build_object('ok', true, 'usedCredit', true);
  end if;
  return jsonb_build_object('ok', false, 'limit', lim.generations_per_month, 'plan', sub.plan);
end;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles             enable row level security;
alter table public.organizations        enable row level security;
alter table public.organization_members enable row level security;
alter table public.brand_profiles       enable row level security;
alter table public.campaigns            enable row level security;
alter table public.campaign_sections    enable row level security;
alter table public.campaign_selections  enable row level security;
alter table public.campaign_templates   enable row level security;
alter table public.ai_jobs              enable row level security;
alter table public.subscriptions        enable row level security;
alter table public.plan_limits          enable row level security;
alter table public.campaign_events      enable row level security;
alter table public.audit_logs           enable row level security;
alter table public.ugc_models           enable row level security;
alter table public.ugc_model_styles     enable row level security;
alter table public.campaign_models      enable row level security;

-- profiles: own row; teammates can read names.
create policy profiles_self on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_teammates on public.profiles for select using (
  exists (
    select 1 from organization_members me join organization_members them using (organization_id)
    where me.user_id = auth.uid() and them.user_id = profiles.id
  )
);

-- organizations: members read; admins update. Creation goes through create_organization().
create policy org_read on public.organizations for select using (is_member(id));
create policy org_update on public.organizations for update using (is_admin(id)) with check (is_admin(id));

-- members: members read the roster; admins manage it.
create policy members_read on public.organization_members for select using (is_member(organization_id));
create policy members_manage on public.organization_members for all using (is_admin(organization_id)) with check (is_admin(organization_id));

-- org-owned tables: members read, editors write.
create policy brand_profiles_read  on public.brand_profiles for select using (is_member(organization_id));
create policy brand_profiles_write on public.brand_profiles for all using (can_edit(organization_id)) with check (can_edit(organization_id));

create policy campaigns_read  on public.campaigns for select using (is_member(organization_id));
create policy campaigns_write on public.campaigns for all using (can_edit(organization_id)) with check (can_edit(organization_id));

create policy templates_read  on public.campaign_templates for select using (is_member(organization_id));
create policy templates_write on public.campaign_templates for all using (can_edit(organization_id)) with check (can_edit(organization_id));

-- campaign children: authorize through the parent campaign.
create policy sections_read on public.campaign_sections for select using (
  exists (select 1 from campaigns c where c.id = campaign_id and is_member(c.organization_id)));
create policy sections_insert on public.campaign_sections for insert with check (
  exists (select 1 from campaigns c where c.id = campaign_id and can_edit(c.organization_id)));
create policy sections_update on public.campaign_sections for update using (
  exists (select 1 from campaigns c where c.id = campaign_id and can_edit(c.organization_id)));

create policy selections_read on public.campaign_selections for select using (
  exists (select 1 from campaigns c where c.id = campaign_id and is_member(c.organization_id)));
create policy selections_write on public.campaign_selections for all using (
  exists (select 1 from campaigns c where c.id = campaign_id and can_edit(c.organization_id)))
  with check (exists (select 1 from campaigns c where c.id = campaign_id and can_edit(c.organization_id)));

create policy campaign_models_read on public.campaign_models for select using (
  exists (select 1 from campaigns c where c.id = campaign_id and is_member(c.organization_id)));
create policy campaign_models_write on public.campaign_models for all using (
  exists (select 1 from campaigns c where c.id = campaign_id and can_edit(c.organization_id)))
  with check (exists (select 1 from campaigns c where c.id = campaign_id and can_edit(c.organization_id)));

-- Server-written tables: members read; writes only via the service role (bypasses RLS).
create policy jobs_read     on public.ai_jobs        for select using (is_member(organization_id));
create policy subs_read     on public.subscriptions  for select using (is_member(organization_id));
create policy limits_read   on public.plan_limits    for select using (auth.uid() is not null);
create policy events_read   on public.campaign_events for select using (is_admin(organization_id));
create policy audit_read    on public.audit_logs     for select using (is_member(organization_id));

-- Roster: active core models are visible to any signed-in user; uploads only to their org.
create policy models_read on public.ugc_models for select using (
  (is_core and status = 'active' and auth.uid() is not null) or (owner_org_id is not null and is_member(owner_org_id)));
create policy models_write_own on public.ugc_models for all using (
  not is_core and owner_org_id is not null and can_edit(owner_org_id))
  with check (not is_core and owner_org_id is not null and can_edit(owner_org_id));
create policy model_styles_read on public.ugc_model_styles for select using (
  exists (select 1 from ugc_models m where m.id = model_id));  -- inherits ugc_models visibility via its RLS

-- ---------------------------------------------------------------------------
-- Storage buckets (private; access through signed URLs)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public) values ('brand-assets', 'brand-assets', false), ('exports', 'exports', false)
  on conflict (id) do nothing;

-- Object paths start with the organization id: <org_id>/...
create policy brand_assets_read on storage.objects for select using (
  bucket_id in ('brand-assets', 'exports') and is_member(((storage.foldername(name))[1])::uuid));
create policy brand_assets_write on storage.objects for insert with check (
  bucket_id = 'brand-assets' and can_edit(((storage.foldername(name))[1])::uuid));
create policy brand_assets_delete on storage.objects for delete using (
  bucket_id = 'brand-assets' and can_edit(((storage.foldername(name))[1])::uuid));
