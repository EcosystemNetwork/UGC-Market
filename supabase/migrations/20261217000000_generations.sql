-- Generations library: one row per thing a user generated (a full campaign run,
-- a section rewrite, a video render). Rows keep the final output, so the library
-- outlives job pruning and campaign deletion. Mirrors the Prisma `Generation` model.

alter table public.ai_jobs drop constraint if exists ai_jobs_job_type_check;
alter table public.ai_jobs add constraint ai_jobs_job_type_check check (job_type in ('generate', 'section', 'rebuild', 'video'));

create table public.generations (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id     uuid references public.campaigns (id) on delete set null,
  job_id          uuid unique references public.ai_jobs (id) on delete set null,
  kind            text not null check (kind in ('campaign', 'section', 'video')),
  title           text not null check (char_length(title) between 1 and 200),
  status          text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed')),
  input           jsonb not null default '{}'::jsonb,
  output          jsonb not null default '{}'::jsonb,
  file_url        text,  -- Storage path or app URL of playable/downloadable media
  mime_type       text,
  bytes           bigint,
  seconds         real,
  provider        text,
  cost_cents      integer,
  error_message   text,
  favorite        boolean not null default false,
  deleted_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  finished_at     timestamptz
);
create index generations_user_idx on public.generations (user_id, organization_id, created_at desc) where deleted_at is null;
create index generations_org_kind_idx on public.generations (organization_id, kind, created_at desc);
create index generations_campaign_idx on public.generations (campaign_id);

alter table public.generations enable row level security;

-- Each user sees and manages only their own generations, and only while a member of the org.
-- Rows are created and finished by the server (service role), which bypasses RLS.
create policy generations_read on public.generations for select
  using (user_id = auth.uid() and is_member(organization_id));
create policy generations_update on public.generations for update
  using (user_id = auth.uid() and is_member(organization_id))
  with check (user_id = auth.uid() and is_member(organization_id));

-- Users may only rename, favorite or soft-delete; everything else is written by the server.
create function public.generations_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.role() = 'authenticated' and (
       new.user_id is distinct from old.user_id or new.organization_id is distinct from old.organization_id
    or new.campaign_id is distinct from old.campaign_id or new.job_id is distinct from old.job_id
    or new.kind is distinct from old.kind or new.status is distinct from old.status
    or new.input is distinct from old.input or new.output is distinct from old.output
    or new.file_url is distinct from old.file_url or new.cost_cents is distinct from old.cost_cents
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'only title, favorite and deleted_at can be changed';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger generations_guard before update on public.generations
  for each row execute function public.generations_guard();
