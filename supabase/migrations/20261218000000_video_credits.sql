-- Finished AI videos are billed separately from campaign generations: a plan includes a few
-- final renders a month, then the organization spends purchased video credits. Previews are free.
alter table public.subscriptions
  add column video_credits integer not null default 0 check (video_credits >= 0);

alter table public.plan_limits
  add column if not exists videos_per_month integer not null default 0;

update public.plan_limits set videos_per_month = case plan
  when 'starter' then 1 when 'growth' then 5 when 'agency' then 12 else 0 end;
