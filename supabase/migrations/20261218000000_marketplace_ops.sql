-- Marketplace operations: dispute resolution by platform admins, and notifications (stored, then emailed).
-- Mirrors prisma/schema.prisma. Uploaded deliveries are files served by the app, not table rows.

alter table public.applications
  add column dispute_resolution  text check (dispute_resolution in ('released', 'refunded')),
  add column dispute_note        text,
  add column dispute_resolved_at timestamptz;

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null,
  subject     text not null,
  body        text not null,
  link        text,
  emailed_at  timestamptz,
  email_error text,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;
-- Users read their own and may mark them read; the server writes them.
create policy notifications_own_read on public.notifications for select using (user_id = auth.uid());
create policy notifications_own_mark on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update (user_id, kind, subject, body, link, emailed_at, email_error, created_at) on public.notifications from authenticated;
