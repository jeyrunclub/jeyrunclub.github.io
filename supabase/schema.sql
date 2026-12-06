-- ============================================================
-- Jeyrun member app — Supabase schema
-- Run once in the Supabase SQL editor (Dashboard → SQL Editor → New query).
-- Idempotent: safe to re-run.
-- ============================================================

-- ---------- profiles ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text,
  phone       text,
  status      text not null default 'pending'
                check (status in ('pending','approved','rejected')),
  role        text not null default 'student'
                check (role in ('student','coach')),
  created_at  timestamptz not null default now()
);

-- ---------- plans (one row per student per week, Saturday-start) ----------
-- The coach fills one row per day of the week in `plan_days`; the student
-- reads it day by day. `plan_text` holds weeks written before the table
-- existed and is still shown when a week has no `plan_days`.
-- `sessions`/`notes` are leftovers from the old planner and are never read.
create table if not exists public.plans (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.profiles(id) on delete cascade,
  week_start   date not null, -- the Saturday (Persian week start)
  -- One entry per day of the week, index 0 = Saturday .. 6 = Friday:
  --   [{"workout": "...", "note": "..."}, ...]
  plan_days    jsonb not null default '[]'::jsonb,
  plan_text    text,                               -- legacy free-text weeks
  sessions     jsonb not null default '[]'::jsonb, -- legacy, unused
  notes        text,                               -- legacy, unused
  updated_by   uuid references public.profiles(id),
  updated_at   timestamptz not null default now(),
  unique(student_id, week_start)
);

-- Existing installs: add the column.
-- What the runner is training for, in their own words: «ماراتن استانبول»,
-- «صعود دماوند», «اولین نیمه‌ماراتن». Free text, because a goal is a race far
-- more often than it is a time. pr_10k/goal_10k are the earlier 10k-specific
-- pair, kept so nothing already typed is lost, but no longer shown anywhere.
alter table public.profiles add column if not exists training_goal text;
alter table public.profiles add column if not exists avatar_path   text;
alter table public.profiles add column if not exists pr_10k   text;  -- legacy
alter table public.profiles add column if not exists goal_10k text;  -- legacy

alter table public.plans add column if not exists plan_text text;
alter table public.plans
  add column if not exists plan_days jsonb not null default '[]'::jsonb;

create index if not exists plans_student_week_idx
  on public.plans(student_id, week_start desc);

-- ---------- bootstrap coach emails ----------
-- Any account created with one of these emails is auto-approved as coach.
-- Edit this list and re-run this file to grant coach access to a new email
-- (existing accounts are updated by the UPDATE at the bottom).
create or replace function public._is_bootstrap_coach(em text)
returns boolean
language sql
immutable
as $$
  select lower(em) = any(array[
    'pjsofts@gmail.com',
    'salar.piri71@gmail.com'
  ]);
$$;

-- ---------- auto-create profile on signup ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  bootstrap boolean := public._is_bootstrap_coach(new.email);
begin
  insert into public.profiles (id, full_name, phone, role, status)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_user_meta_data->>'phone', ''),
    case when bootstrap then 'coach'    else 'student' end,
    case when bootstrap then 'approved' else 'pending' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- helpers ----------
create or replace function public.is_coach()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(
    select 1 from public.profiles
    where id = auth.uid() and role = 'coach'
  );
$$;

-- coach-only: change a profile's status / role (approve, promote, reject)
create or replace function public.set_profile_status(
  target uuid,
  new_status text,
  new_role text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_coach() then
    raise exception 'only coach can change status/role';
  end if;
  if new_status not in ('pending','approved','rejected') then
    raise exception 'invalid status';
  end if;
  if new_role is not null and new_role not in ('student','coach') then
    raise exception 'invalid role';
  end if;
  update public.profiles
     set status = new_status,
         role   = coalesce(new_role, role)
   where id = target;
end;
$$;

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.plans    enable row level security;

-- profiles: everyone sees their own; coach sees all
drop policy if exists "profiles: self read"  on public.profiles;
drop policy if exists "profiles: self edit"  on public.profiles;
drop policy if exists "profiles: coach read" on public.profiles;
drop policy if exists "profiles: coach edit" on public.profiles;

create policy "profiles: self read"
  on public.profiles for select
  using (id = auth.uid());

create policy "profiles: self edit"
  on public.profiles for update
  using (id = auth.uid());
-- column-level grants below restrict what a self-edit can actually change.

create policy "profiles: coach read"
  on public.profiles for select
  using (public.is_coach());

create policy "profiles: coach edit"
  on public.profiles for update
  using (public.is_coach());

-- Lock down which columns a normal user can UPDATE.
-- (Coach still edits status/role via set_profile_status(), which is security-definer.)
revoke update on public.profiles from authenticated;
grant  update (full_name, phone, training_goal, pr_10k, goal_10k, avatar_path) on public.profiles to authenticated;
grant  select on public.profiles to authenticated;

-- plans: student reads own (read-only); coach can CRUD everything.
drop policy if exists "plans: student read"  on public.plans;
drop policy if exists "plans: student edit"  on public.plans;
drop policy if exists "plans: coach all"     on public.plans;

create policy "plans: student read"
  on public.plans for select
  using (student_id = auth.uid());

create policy "plans: coach all"
  on public.plans for all
  using (public.is_coach())
  with check (public.is_coach());

-- Grants are role-wide (coach and student are both `authenticated`), so the
-- write side is gated by RLS alone: with no student UPDATE/INSERT policy, only
-- the coach's "plans: coach all" policy admits a write.
grant select, insert, update, delete on public.plans to authenticated;

-- ---------- day_logs (the student's own record of a session) ----------
-- One row per student per calendar day. The coach writes the plan; the student
-- writes whether they actually did it. Deliberately separate from `plans` so a
-- student never needs write access to the plan itself.
create table if not exists public.day_logs (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.profiles(id) on delete cascade,
  day         date not null,
  done        boolean not null default false,
  note        text,
  photo_path  text,   -- object name inside the `session-photos` bucket
  updated_at  timestamptz not null default now(),
  unique(student_id, day)
);

create index if not exists day_logs_student_day_idx
  on public.day_logs(student_id, day desc);

alter table public.day_logs enable row level security;

drop policy if exists "day_logs: student own" on public.day_logs;
drop policy if exists "day_logs: coach read"  on public.day_logs;

-- The log belongs to the student: they are the only one who can write it.
create policy "day_logs: student own"
  on public.day_logs for all
  using (student_id = auth.uid())
  with check (student_id = auth.uid());

create policy "day_logs: coach read"
  on public.day_logs for select
  using (public.is_coach());

grant select, insert, update, delete on public.day_logs to authenticated;

-- ---------- coach-only view of all users (joins auth.users for email) ----------
-- The return type changes when columns are added, so drop before replacing.
drop function if exists public.list_all_users();
create or replace function public.list_all_users()
returns table (
  id         uuid,
  full_name  text,
  email      text,
  phone      text,
  role       text,
  status     text,
  training_goal text,
  pr_10k     text,
  goal_10k   text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.full_name, u.email::text, p.phone, p.role, p.status,
         p.training_goal, p.pr_10k, p.goal_10k, p.created_at
    from public.profiles p
    join auth.users u on u.id = p.id
   where public.is_coach()
   order by
     case p.status when 'pending' then 0 when 'approved' then 1 else 2 end,
     p.full_name nulls last;
$$;

revoke execute on function public.list_all_users() from public;
grant  execute on function public.list_all_users() to authenticated;

-- ---------- Leaderboard (removed) ----------
-- The app no longer tracks per-session completion, so the leaderboard is gone.
drop function if exists public.leaderboard(date, date);

-- ---------- promote any existing accounts on the bootstrap list ----------
-- (idempotent; runs every time this file is executed)
update public.profiles p
   set role = 'coach', status = 'approved'
  from auth.users u
 where p.id = u.id
   and public._is_bootstrap_coach(u.email)
   and (p.role <> 'coach' or p.status <> 'approved');

-- ---------- Storage bucket for session photos ----------
-- Private. Students upload a photo with a day's log; the coach reads them back.
-- Every view mints a short-lived signed URL.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('session-photos', 'session-photos', false, 10485760,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public             = excluded.public,
  file_size_limit    = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Students CRUD only files under their own user-id folder
drop policy if exists "session-photos: student own" on storage.objects;
create policy "session-photos: student own"
  on storage.objects for all
  to authenticated
  using  (bucket_id = 'session-photos'
      and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'session-photos'
      and auth.uid()::text = (storage.foldername(name))[1]);

-- Coaches can read everyone's photos
drop policy if exists "session-photos: coach read" on storage.objects;
create policy "session-photos: coach read"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'session-photos' and public.is_coach());

-- ---------- Storage bucket for profile pictures ----------
-- PUBLIC, unlike session photos. The leaderboard shows every member's picture
-- at once; signing a URL per row would mean a round trip per member on every
-- render. The trade is that an avatar URL works for anyone who has it — they
-- are profile pictures in a members' app, not private documents.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 3145728,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public             = excluded.public,
  file_size_limit    = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Anyone may read; you may only write inside your own user-id folder.
drop policy if exists "avatars: public read" on storage.objects;
create policy "avatars: public read"
  on storage.objects for select
  using (bucket_id = 'avatars');

drop policy if exists "avatars: own write" on storage.objects;
create policy "avatars: own write"
  on storage.objects for all
  to authenticated
  using  (bucket_id = 'avatars'
      and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'avatars'
      and auth.uid()::text = (storage.foldername(name))[1]);

-- ---------- Leaderboard ----------
-- Students may only select their OWN day_logs, so counting everybody has to
-- happen inside a security-definer function. It exposes nothing beyond a name,
-- a picture and two counts — no emails, no notes, no plans.
--
-- The membership check in the WHERE clause is the thing that actually protects
-- it. A grant alone did not: the publishable key is in the client bundle, so
-- "anyone authenticated" is close to "anyone", and an anonymous caller was
-- getting the whole board back. Guarding inside the body is how
-- list_all_users() does it too, and it holds no matter how the grants drift.
drop function if exists public.leaderboard();
create or replace function public.leaderboard()
returns table (
  id          uuid,
  full_name   text,
  avatar_path text,
  pr_10k      text,
  done_total  bigint,
  done_week   bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id,
         p.full_name,
         p.avatar_path,
         p.pr_10k,
         count(dl.id) filter (where dl.done)                             as done_total,
         count(dl.id) filter (where dl.done and dl.day >= (current_date - 6)) as done_week
    from public.profiles p
    left join public.day_logs dl on dl.student_id = p.id
   where p.status = 'approved'
     and p.role <> 'coach'
     and exists (
       select 1 from public.profiles viewer
        where viewer.id = auth.uid()
          and (viewer.role = 'coach' or viewer.status = 'approved')
     )
   group by p.id, p.full_name, p.avatar_path, p.pr_10k
   order by done_total desc, done_week desc, p.full_name nulls last;
$$;

-- Approved members and the coach can read the board; nobody anonymous can.
revoke execute on function public.leaderboard() from public, anon;
grant execute on function public.leaderboard() to authenticated;

-- ---------- announcements (the club feed) ----------
-- Salar posts, everyone reads, everyone can like and comment. One table per
-- verb rather than counters on the post, so a like is idempotent by primary
-- key and nothing has to be kept in sync.
create table if not exists public.announcements (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references public.profiles(id) on delete cascade,
  body       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.announcement_comments (
  id              uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  author_id       uuid not null references public.profiles(id) on delete cascade,
  body            text not null,
  created_at      timestamptz not null default now()
);

create table if not exists public.announcement_likes (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create index if not exists announcements_created_idx
  on public.announcements(created_at desc);
create index if not exists announcement_comments_post_idx
  on public.announcement_comments(announcement_id, created_at);

-- "Is the caller in the club?" — used by every policy below. security definer
-- so it can read profiles without the caller needing a policy that lets them
-- see anyone but themselves. It is never used in a policy ON profiles, which
-- is what would make it recurse.
create or replace function public._is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid()
       and (p.role = 'coach' or p.status = 'approved')
  );
$$;
revoke execute on function public._is_member() from public, anon;
grant  execute on function public._is_member() to authenticated;

alter table public.announcements          enable row level security;
alter table public.announcement_comments  enable row level security;
alter table public.announcement_likes     enable row level security;

drop policy if exists "announcements: member read" on public.announcements;
drop policy if exists "announcements: coach write" on public.announcements;

create policy "announcements: member read"
  on public.announcements for select
  using (public._is_member());

-- Only the coach posts, and only as themselves.
create policy "announcements: coach write"
  on public.announcements for all
  using (exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role = 'coach'))
  with check (author_id = auth.uid()
          and exists (select 1 from public.profiles p
                       where p.id = auth.uid() and p.role = 'coach'));

drop policy if exists "comments: member read"   on public.announcement_comments;
drop policy if exists "comments: own write"     on public.announcement_comments;
drop policy if exists "comments: own delete"    on public.announcement_comments;

create policy "comments: member read"
  on public.announcement_comments for select
  using (public._is_member());

create policy "comments: own write"
  on public.announcement_comments for insert
  with check (author_id = auth.uid() and public._is_member());

-- Your own comment, or the coach clearing something up.
create policy "comments: own delete"
  on public.announcement_comments for delete
  using (author_id = auth.uid()
      or exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role = 'coach'));

drop policy if exists "likes: member read" on public.announcement_likes;
drop policy if exists "likes: own write"   on public.announcement_likes;
drop policy if exists "likes: own delete"  on public.announcement_likes;

create policy "likes: member read"
  on public.announcement_likes for select
  using (public._is_member());

create policy "likes: own write"
  on public.announcement_likes for insert
  with check (user_id = auth.uid() and public._is_member());

create policy "likes: own delete"
  on public.announcement_likes for delete
  using (user_id = auth.uid());

grant select, insert, update, delete on public.announcements         to authenticated;
grant select, insert, delete         on public.announcement_comments to authenticated;
grant select, insert, delete         on public.announcement_likes    to authenticated;

-- Reading the feed needs the poster's and each commenter's name and picture,
-- and a student may only select their own profiles row — the same wall the
-- leaderboard hit. So the feed comes back through security-definer functions
-- that expose a name and an avatar and nothing else: no email, no phone.
-- The membership check lives in the body, because the publishable key ships
-- in the client bundle and a grant alone protects nothing.
drop function if exists public.announcement_feed(int);
create or replace function public.announcement_feed(limit_n int default 20)
returns table (
  id            uuid,
  body          text,
  created_at    timestamptz,
  updated_at    timestamptz,
  author_id     uuid,
  author_name   text,
  author_avatar text,
  like_count    bigint,
  comment_count bigint,
  liked_by_me   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select a.id, a.body, a.created_at, a.updated_at,
         a.author_id, p.full_name, p.avatar_path,
         (select count(*) from public.announcement_likes l
           where l.announcement_id = a.id),
         (select count(*) from public.announcement_comments c
           where c.announcement_id = a.id),
         exists (select 1 from public.announcement_likes l
                  where l.announcement_id = a.id and l.user_id = auth.uid())
    from public.announcements a
    join public.profiles p on p.id = a.author_id
   where public._is_member()
   order by a.created_at desc
   limit greatest(1, least(coalesce(limit_n, 20), 100));
$$;
revoke execute on function public.announcement_feed(int) from public, anon;
grant  execute on function public.announcement_feed(int) to authenticated;

drop function if exists public.announcement_thread(uuid);
create or replace function public.announcement_thread(post uuid)
returns table (
  id            uuid,
  body          text,
  created_at    timestamptz,
  author_id     uuid,
  author_name   text,
  author_avatar text
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.body, c.created_at,
         c.author_id, p.full_name, p.avatar_path
    from public.announcement_comments c
    join public.profiles p on p.id = c.author_id
   where c.announcement_id = post
     and public._is_member()
   order by c.created_at;
$$;
revoke execute on function public.announcement_thread(uuid) from public, anon;
grant  execute on function public.announcement_thread(uuid) to authenticated;

-- ---------- Storage bucket for announcement photos ----------
-- Private, like session photos: these are the club's own pictures, and a
-- feed of twenty posts mints its signed URLs in one batched call, so the
-- reason avatars are public (a round trip per row) does not apply here.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feed-photos', 'feed-photos', false, 10485760,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public             = excluded.public,
  file_size_limit    = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Every member may read them; only the coach may write, and only inside their
-- own user-id folder.
drop policy if exists "feed-photos: member read" on storage.objects;
create policy "feed-photos: member read"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'feed-photos' and public._is_member());

drop policy if exists "feed-photos: coach write" on storage.objects;
create policy "feed-photos: coach write"
  on storage.objects for all
  to authenticated
  using  (bucket_id = 'feed-photos'
      and public.is_coach()
      and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'feed-photos'
      and public.is_coach()
      and auth.uid()::text = (storage.foldername(name))[1]);

alter table public.announcements add column if not exists photo_path text;

-- Recreated to carry photo_path. Same guard, same columns otherwise.
drop function if exists public.announcement_feed(int);
create or replace function public.announcement_feed(limit_n int default 20)
returns table (
  id            uuid,
  body          text,
  photo_path    text,
  created_at    timestamptz,
  updated_at    timestamptz,
  author_id     uuid,
  author_name   text,
  author_avatar text,
  like_count    bigint,
  comment_count bigint,
  liked_by_me   boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select a.id, a.body, a.photo_path, a.created_at, a.updated_at,
         a.author_id, p.full_name, p.avatar_path,
         (select count(*) from public.announcement_likes l
           where l.announcement_id = a.id),
         (select count(*) from public.announcement_comments c
           where c.announcement_id = a.id),
         exists (select 1 from public.announcement_likes l
                  where l.announcement_id = a.id and l.user_id = auth.uid())
    from public.announcements a
    join public.profiles p on p.id = a.author_id
   where public._is_member()
   order by a.created_at desc
   limit greatest(1, least(coalesce(limit_n, 20), 100));
$$;
revoke execute on function public.announcement_feed(int) from public, anon;
grant  execute on function public.announcement_feed(int) to authenticated;

-- ---------- personal records, per distance ----------
-- profiles.pr_10k held one number because the app only ever asked about 10k.
-- A record event lets each runner pick their own distance, so a record is now
-- (runner, distance). The 10k row is mirrored back into profiles.pr_10k so the
-- leaderboard and the runner's own card keep working untouched.
create table if not exists public.personal_records (
  student_id  uuid not null references public.profiles(id) on delete cascade,
  distance_m  int  not null,
  time_text   text not null,
  achieved_on date,
  updated_at  timestamptz not null default now(),
  primary key (student_id, distance_m)
);

-- Carry across whatever is already on the profiles.
insert into public.personal_records (student_id, distance_m, time_text)
select id, 10000, pr_10k from public.profiles
 where pr_10k is not null and pr_10k <> ''
on conflict (student_id, distance_m) do nothing;

-- ---------- the events ----------
-- `distances` is what the event offers; each entry still carries its own, so
-- one runner may do 5k on a day the rest run 21k.
create table if not exists public.events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  event_date  date not null,
  start_time  text,
  place       text,
  distances   int[] not null default '{5000,10000}',
  status      text not null default 'open' check (status in ('open','done')),
  created_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.event_entries (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  distance_m  int  not null,
  -- The record they held when they named a target. Snapshotted, because an
  -- improvement computed against a live record silently rewrites itself the
  -- moment that record changes.
  prior_time  text,
  target_time text,
  result_time text,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (event_id, student_id)
);

create index if not exists events_date_idx on public.events(event_date desc);
create index if not exists event_entries_event_idx on public.event_entries(event_id);

-- "mm:ss" or "h:mm:ss" to seconds; anything else is null and sorts last.
create or replace function public._secs(t text)
returns int language sql immutable as $$
  select case
    when t is null or btrim(t) = '' then null
    when btrim(t) ~ '^[0-9]{1,3}:[0-9]{1,2}$'
      then split_part(btrim(t), ':', 1)::int * 60 + split_part(btrim(t), ':', 2)::int
    when btrim(t) ~ '^[0-9]{1,2}:[0-9]{1,2}:[0-9]{1,2}$'
      then split_part(btrim(t), ':', 1)::int * 3600
         + split_part(btrim(t), ':', 2)::int * 60
         + split_part(btrim(t), ':', 3)::int
    else null
  end;
$$;

alter table public.personal_records enable row level security;
alter table public.events           enable row level security;
alter table public.event_entries    enable row level security;

drop policy if exists "records: own read"     on public.personal_records;
drop policy if exists "records: coach read"   on public.personal_records;
create policy "records: own read"
  on public.personal_records for select
  using (student_id = auth.uid() or public.is_coach());

drop policy if exists "events: member read" on public.events;
drop policy if exists "events: coach write" on public.events;
create policy "events: member read"
  on public.events for select using (public._is_member());
create policy "events: coach write"
  on public.events for all
  using (public.is_coach())
  with check (public.is_coach());

-- Everyone in the club sees everyone's entries: that is the ceremony.
drop policy if exists "entries: member read" on public.event_entries;
create policy "entries: member read"
  on public.event_entries for select using (public._is_member());

grant select on public.events to authenticated;
grant insert, update, delete on public.events to authenticated;
grant select on public.event_entries   to authenticated;
grant select on public.personal_records to authenticated;

-- ---------- writes go through functions, so the rules live in one place ----------

-- Name a distance and a target. Allowed until the day of the event: after
-- that a "target" chosen with the result in hand is not a target.
create or replace function public.set_event_entry(
  p_event uuid, p_distance int, p_target text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_date date;
  v_prior text;
begin
  if not public._is_member() then
    raise exception 'not a member';
  end if;

  select event_date into v_date from public.events where id = p_event;
  if v_date is null then raise exception 'no such event'; end if;
  if current_date > v_date then raise exception 'targets are closed'; end if;
  if public._secs(p_target) is null and p_target is not null and btrim(p_target) <> '' then
    raise exception 'bad time';
  end if;

  select time_text into v_prior
    from public.personal_records
   where student_id = auth.uid() and distance_m = p_distance;

  insert into public.event_entries (event_id, student_id, distance_m, prior_time, target_time)
  values (p_event, auth.uid(), p_distance, v_prior, nullif(btrim(p_target), ''))
  on conflict (event_id, student_id) do update
    set distance_m  = excluded.distance_m,
        -- Changing distance changes which record they are chasing.
        prior_time  = case when public.event_entries.distance_m = excluded.distance_m
                           then public.event_entries.prior_time else excluded.prior_time end,
        target_time = excluded.target_time,
        updated_at  = now();
end;
$$;

-- Record what you actually ran. Your own row; the coach may fix anyone's.
create or replace function public.set_event_result(
  p_event uuid, p_student uuid, p_result text, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_entry public.event_entries;
  v_date  date;
  v_best  int;
  v_new   int;
begin
  if p_student <> auth.uid() and not public.is_coach() then
    raise exception 'not yours';
  end if;
  if not public._is_member() then raise exception 'not a member'; end if;

  select * into v_entry from public.event_entries
   where event_id = p_event and student_id = p_student;
  if v_entry.id is null then raise exception 'no entry — pick a distance first'; end if;

  v_new := public._secs(p_result);
  if p_result is not null and btrim(p_result) <> '' and v_new is null then
    raise exception 'bad time';
  end if;

  update public.event_entries
     set result_time = nullif(btrim(p_result), ''),
         note        = coalesce(p_note, note),
         updated_at  = now()
   where id = v_entry.id;

  if v_new is null then return; end if;

  select event_date into v_date from public.events where id = p_event;

  -- A faster time becomes the record for that distance, and the 10k mirrors
  -- back to profiles so the leaderboard needs to know nothing about events.
  select public._secs(time_text) into v_best
    from public.personal_records
   where student_id = p_student and distance_m = v_entry.distance_m;

  if v_best is null or v_new < v_best then
    insert into public.personal_records (student_id, distance_m, time_text, achieved_on)
    values (p_student, v_entry.distance_m, btrim(p_result), v_date)
    on conflict (student_id, distance_m) do update
      set time_text = excluded.time_text,
          achieved_on = excluded.achieved_on,
          updated_at = now();

    if v_entry.distance_m = 10000 then
      update public.profiles set pr_10k = btrim(p_result) where id = p_student;
    end if;
  end if;
end;
$$;

-- The board for one event: names and pictures and nothing else from profiles.
drop function if exists public.event_board(uuid);
create or replace function public.event_board(p_event uuid)
returns table (
  student_id    uuid,
  full_name     text,
  avatar_path   text,
  distance_m    int,
  prior_time    text,
  target_time   text,
  result_time   text,
  note          text,
  improvement_s int,
  hit_target    boolean,
  is_pr         boolean
)
language sql stable security definer set search_path = public as $$
  select e.student_id, p.full_name, p.avatar_path, e.distance_m,
         e.prior_time, e.target_time, e.result_time, e.note,
         case when public._secs(e.result_time) is not null
               and public._secs(e.prior_time)  is not null
              then public._secs(e.prior_time) - public._secs(e.result_time) end,
         case when public._secs(e.result_time) is not null
               and public._secs(e.target_time) is not null
              then public._secs(e.result_time) <= public._secs(e.target_time) end,
         case when public._secs(e.result_time) is not null
              then public._secs(e.prior_time) is null
                or public._secs(e.result_time) < public._secs(e.prior_time) end
    from public.event_entries e
    join public.profiles p on p.id = e.student_id
   where e.event_id = p_event
     and public._is_member()
   order by e.distance_m,
            (case when public._secs(e.result_time) is not null
                   and public._secs(e.prior_time)  is not null
                  then public._secs(e.prior_time) - public._secs(e.result_time) end) desc nulls last,
            public._secs(e.result_time) asc nulls last,
            p.full_name;
$$;

-- Your own records, for the entry form.
drop function if exists public.my_records();
create or replace function public.my_records()
returns table (distance_m int, time_text text, achieved_on date)
language sql stable security definer set search_path = public as $$
  select distance_m, time_text, achieved_on
    from public.personal_records
   where student_id = auth.uid()
   order by distance_m;
$$;

revoke execute on function public.set_event_entry(uuid, int, text)          from public, anon;
revoke execute on function public.set_event_result(uuid, uuid, text, text)  from public, anon;
revoke execute on function public.event_board(uuid)                         from public, anon;
revoke execute on function public.my_records()                              from public, anon;
grant  execute on function public.set_event_entry(uuid, int, text)          to authenticated;
grant  execute on function public.set_event_result(uuid, uuid, text, text)  to authenticated;
grant  execute on function public.event_board(uuid)                         to authenticated;
grant  execute on function public.my_records()                              to authenticated;

--
-- Rows written by triggers, read by their owner and nobody else. This is the
-- part of "notify everyone" that Supabase can actually do on its own: a phone
-- that buzzes while the app is closed needs Web Push through Apple's and
-- Google's services, which is a separate piece of work with a real chance of
-- not being reachable from Iran.

create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text,
  href       text,
  actor_id   uuid references public.profiles(id) on delete set null,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx
  on public.notifications(user_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications(user_id) where read_at is null;

alter table public.notifications enable row level security;

drop policy if exists "notifications: own read"  on public.notifications;
drop policy if exists "notifications: own write" on public.notifications;

create policy "notifications: own read"
  on public.notifications for select using (user_id = auth.uid());

-- Marking your own as read. Rows are only ever created by the triggers below,
-- which run as definer — there is no insert policy, so no client can forge one.
create policy "notifications: own write"
  on public.notifications for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, update on public.notifications to authenticated;

-- Everyone in the club except the person who caused it.
create or replace function public._notify_members(
  p_kind text, p_title text, p_body text, p_href text, p_actor uuid
) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  select p.id, p_kind, p_title, left(coalesce(p_body, ''), 140), p_href, p_actor
    from public.profiles p
   where p.status = 'approved'
     and (p_actor is null or p.id <> p_actor);
$$;

-- ---------- an announcement ----------
create or replace function public._on_announcement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._notify_members(
    'announcement', 'اطلاعیه‌ی تازه', new.body, '/app/news', new.author_id);
  return new;
end;
$$;
drop trigger if exists notify_announcement on public.announcements;
create trigger notify_announcement after insert on public.announcements
  for each row execute function public._on_announcement();

-- ---------- a comment: the post's author and everyone else in the thread ----------
create or replace function public._on_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  select full_name into v_name from public.profiles where id = new.author_id;

  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  select distinct t.uid, 'comment',
         coalesce(v_name, 'یکی از اعضا') || ' نظر داد',
         left(new.body, 140), '/app/news', new.author_id
    from (
      select a.author_id as uid from public.announcements a where a.id = new.announcement_id
      union
      select c.author_id from public.announcement_comments c
       where c.announcement_id = new.announcement_id
    ) t
   where t.uid is not null and t.uid <> new.author_id;

  return new;
end;
$$;
drop trigger if exists notify_comment on public.announcement_comments;
create trigger notify_comment after insert on public.announcement_comments
  for each row execute function public._on_comment();

-- ---------- a record day ----------
create or replace function public._on_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._notify_members(
    'event', 'رکوردگیری اعلام شد', new.title, '/app/event', new.created_by);
  return new;
end;
$$;
drop trigger if exists notify_event on public.events;
create trigger notify_event after insert on public.events
  for each row execute function public._on_event();

-- ---------- the week's plan, to the one runner it belongs to ----------
-- Only when the table actually changed and is not empty: the coach's editor
-- saves on every keystroke-worth of work, and an empty save is not news.
create or replace function public._on_plan() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.plan_days is null or jsonb_array_length(new.plan_days) = 0 then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.plan_days is not distinct from new.plan_days then
    return new;
  end if;
  if new.updated_by is not null and new.updated_by = new.student_id then
    return new;
  end if;

  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  values (new.student_id, 'plan', 'برنامه‌ی تازه', 'برنامه‌ی هفته‌ات نوشته شد.',
          '/app', new.updated_by);
  return new;
end;
$$;
drop trigger if exists notify_plan on public.plans;
create trigger notify_plan after insert or update on public.plans
  for each row execute function public._on_plan();

-- ---------- somebody asking to join, to the coach ----------
create or replace function public._on_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'pending' then return new; end if;
  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  select c.id, 'signup', 'درخواست عضویت',
         coalesce(new.full_name, 'یک نفر') || ' می‌خواهد عضو شود.',
         '/app/coach', new.id
    from public.profiles c where c.role = 'coach';
  return new;
end;
$$;
drop trigger if exists notify_signup on public.profiles;
create trigger notify_signup after insert on public.profiles
  for each row execute function public._on_signup();

-- Live updates while the app is open.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.notifications;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

--
-- One row per device per member. The endpoint is the push service's URL for
-- that device; p256dh and auth are the keys it gave us to encrypt with. None
-- of it is a secret that lets anyone read anything — it only lets whoever
-- holds it send that device a message, which is why it still lives behind RLS.

create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);

create index if not exists push_subs_user_idx on public.push_subscriptions(user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push: own all" on public.push_subscriptions;
create policy "push: own all"
  on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- ---------- hand each new notification to the sender ----------
-- pg_net posts it and does not wait, so a slow push service cannot hold up
-- the insert that caused it.
create extension if not exists pg_net with schema extensions;

-- Where to send and what to prove. Set once, by you:
--   select public.set_push_config('https://<ref>.functions.supabase.co/push', '<shared secret>');
create table if not exists public.push_config (
  id     int primary key default 1 check (id = 1),
  url    text,
  secret text
);
alter table public.push_config enable row level security;  -- no policy: nobody reads it but definers

create or replace function public.set_push_config(p_url text, p_secret text)
returns void language sql security definer set search_path = public as $$
  insert into public.push_config (id, url, secret) values (1, p_url, p_secret)
  on conflict (id) do update set url = excluded.url, secret = excluded.secret;
$$;
revoke execute on function public.set_push_config(text, text) from public, anon, authenticated;

create or replace function public._on_notification_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v public.push_config;
begin
  select * into v from public.push_config where id = 1;
  if v.url is null then return new; end if;

  perform net.http_post(
    url     := v.url,
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-push-secret', coalesce(v.secret, '')),
    body    := jsonb_build_object(
                 'user_id', new.user_id,
                 'title',   new.title,
                 'body',    coalesce(new.body, ''),
                 'href',    coalesce(new.href, '/app'))
  );
  return new;
end;
$$;

drop trigger if exists push_notification on public.notifications;
create trigger push_notification after insert on public.notifications
  for each row execute function public._on_notification_push();

alter table public.notifications add column if not exists image_path text;

-- Same fan-out as before, plus a picture to carry.
create or replace function public._notify_members(
  p_kind text, p_title text, p_body text, p_href text, p_actor uuid,
  p_image text default null
) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, title, body, href, actor_id, image_path)
  select p.id, p_kind, p_title, left(coalesce(p_body, ''), 140), p_href, p_actor, p_image
    from public.profiles p
   where p.status = 'approved'
     and (p_actor is null or p.id <> p_actor);
$$;

-- The poster's name is the title and the post itself is the body — the way a
-- message from a person reads. A post that is only a photo says so, rather
-- than arriving as a title with nothing under it.
create or replace function public._on_announcement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  select full_name into v_name from public.profiles where id = new.author_id;

  perform public._notify_members(
    'announcement',
    coalesce(nullif(btrim(v_name), ''), 'جیران'),
    case when btrim(coalesce(new.body, '')) <> '' then new.body
         when new.photo_path is not null then 'یک عکس فرستاد'
         else 'اطلاعیه‌ی تازه' end,
    '/app/news',
    new.author_id,
    new.photo_path);
  return new;
end;
$$;

-- Carry the picture through to the sender.
create or replace function public._on_notification_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v public.push_config;
begin
  select * into v from public.push_config where id = 1;
  if v.url is null then return new; end if;

  perform net.http_post(
    url     := v.url,
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-push-secret', coalesce(v.secret, '')),
    body    := jsonb_build_object(
                 'user_id',    new.user_id,
                 'title',      new.title,
                 'body',       coalesce(new.body, ''),
                 'href',       coalesce(new.href, '/app'),
                 'image_path', new.image_path)
  );
  return new;
end;
$$;

-- plan the way every other notification names who caused it.
-- Run once in the Supabase SQL editor. Idempotent.

drop policy if exists "notifications: own delete" on public.notifications;
create policy "notifications: own delete"
  on public.notifications for delete
  using (user_id = auth.uid());

grant delete on public.notifications to authenticated;

-- The list leads with the body now, so the body has to carry the news and the
-- title is just who it came from.
create or replace function public._on_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  if new.plan_days is null or jsonb_array_length(new.plan_days) = 0 then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.plan_days is not distinct from new.plan_days then
    return new;
  end if;
  if new.updated_by is not null and new.updated_by = new.student_id then
    return new;
  end if;

  select full_name into v_name from public.profiles where id = new.updated_by;

  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  values (new.student_id, 'plan',
          coalesce(nullif(btrim(v_name), ''), 'مربی'),
          'برنامه‌ی هفته‌ات نوشته شد.',
          '/app', new.updated_by);
  return new;
end;
$$;

--
-- A member cannot read anyone else's profiles row, so the names and pictures
-- come back through a definer function that returns those two things and
-- nothing else — the same shape as the leaderboard and the event board.

drop function if exists public.announcement_likers(uuid);
create or replace function public.announcement_likers(p_post uuid)
returns table (id uuid, full_name text, avatar_path text, liked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.avatar_path, l.created_at
    from public.announcement_likes l
    join public.profiles p on p.id = l.user_id
   where l.announcement_id = p_post
     and public._is_member()
   order by l.created_at desc;
$$;

revoke execute on function public.announcement_likers(uuid) from public, anon;
grant  execute on function public.announcement_likers(uuid) to authenticated;

-- ============================================================
-- activities.sql
-- ============================================================
-- Activities: profiles, the club feed, comments, likes and several photos.
--
-- An "activity" is a day_logs row the runner has actually put something in:
-- ticked it, wrote a note, or added a photo. Jeyrun is a private club, so every
-- approved member (and the coach) can read every member's activities; only the
-- runner writes their own.
--
-- Run once in the Supabase SQL editor, BEFORE deploying the site that uses it.
-- Idempotent: safe to run again.

-- ---------- day_logs: who can read, and when it was first logged ----------

-- The feed is ordered by when something was logged. updated_at moves on every
-- edit, which would bump an old run back to the top each time a note changed.
alter table public.day_logs add column if not exists created_at timestamptz;
update public.day_logs set created_at = updated_at where created_at is null;
alter table public.day_logs alter column created_at set default now();
alter table public.day_logs alter column created_at set not null;

create index if not exists day_logs_created_idx on public.day_logs(created_at desc);

drop policy if exists "day_logs: member read" on public.day_logs;
create policy "day_logs: member read"
  on public.day_logs for select
  using (public._is_member());

-- ---------- several photos per activity ----------

create table if not exists public.activity_photos (
  id          uuid primary key default gen_random_uuid(),
  log_id      uuid not null references public.day_logs(id) on delete cascade,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  path        text not null unique,   -- object name inside `session-photos`
  position    int  not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists activity_photos_log_idx on public.activity_photos(log_id, position, created_at);

alter table public.activity_photos enable row level security;

drop policy if exists "activity_photos: member read" on public.activity_photos;
drop policy if exists "activity_photos: own write"   on public.activity_photos;

create policy "activity_photos: member read"
  on public.activity_photos for select
  using (public._is_member());

-- Only on your own log: the log_id check stops someone hanging a photo on
-- another member's run.
create policy "activity_photos: own write"
  on public.activity_photos for all
  using (student_id = auth.uid())
  with check (student_id = auth.uid()
          and exists (select 1 from public.day_logs d
                       where d.id = log_id and d.student_id = auth.uid()));

grant select, insert, update, delete on public.activity_photos to authenticated;

-- The one photo each log could hold until now becomes its first photo.
insert into public.activity_photos (log_id, student_id, path, position, created_at)
select d.id, d.student_id, d.photo_path, 0, d.updated_at
  from public.day_logs d
 where d.photo_path is not null
on conflict (path) do nothing;

-- Members can see each other's photos.
drop policy if exists "session-photos: member read" on storage.objects;
create policy "session-photos: member read"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'session-photos' and public._is_member());

-- ---------- comments and likes ----------

create table if not exists public.activity_comments (
  id         uuid primary key default gen_random_uuid(),
  log_id     uuid not null references public.day_logs(id) on delete cascade,
  author_id  uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists activity_comments_log_idx on public.activity_comments(log_id, created_at);

create table if not exists public.activity_likes (
  log_id     uuid not null references public.day_logs(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (log_id, user_id)
);

alter table public.activity_comments enable row level security;
alter table public.activity_likes    enable row level security;

drop policy if exists "activity_comments: member read" on public.activity_comments;
drop policy if exists "activity_comments: own write"   on public.activity_comments;
drop policy if exists "activity_comments: delete"      on public.activity_comments;

create policy "activity_comments: member read"
  on public.activity_comments for select
  using (public._is_member());

create policy "activity_comments: own write"
  on public.activity_comments for insert
  with check (author_id = auth.uid() and public._is_member());

-- The author, the runner whose activity it is, or the coach.
create policy "activity_comments: delete"
  on public.activity_comments for delete
  using (author_id = auth.uid()
      or public.is_coach()
      or exists (select 1 from public.day_logs d
                  where d.id = log_id and d.student_id = auth.uid()));

grant select, insert, delete on public.activity_comments to authenticated;

drop policy if exists "activity_likes: member read" on public.activity_likes;
drop policy if exists "activity_likes: own write"   on public.activity_likes;
drop policy if exists "activity_likes: own delete"  on public.activity_likes;

create policy "activity_likes: member read"
  on public.activity_likes for select
  using (public._is_member());

create policy "activity_likes: own write"
  on public.activity_likes for insert
  with check (user_id = auth.uid() and public._is_member());

create policy "activity_likes: own delete"
  on public.activity_likes for delete
  using (user_id = auth.uid());

grant select, insert, delete on public.activity_likes to authenticated;

-- ---------- reading activities ----------
--
-- A member may only select their own profiles row, so names, pictures and the
-- planned workout come back through definer functions that return exactly
-- that and nothing else (no email, no phone). One call per screen: from
-- Tehran every round trip is a few hundred milliseconds.

-- Saturday that starts the (Persian) week a date is in, and the date's index in it.
create or replace function public._week_sat(d date) returns date
language sql immutable as $$
  select d - ((extract(dow from d)::int + 1) % 7);
$$;

drop function if exists public.activity_list(uuid, uuid, timestamptz, date, int);
create or replace function public.activity_list(
  p_user   uuid        default null,  -- one runner's activities (profile), or everyone (feed)
  p_log    uuid        default null,  -- one activity
  p_before timestamptz default null,  -- feed paging: created_at of the last row shown
  p_before_day date    default null,  -- profile paging: day of the last row shown
  p_limit  int         default 20
)
returns table (
  id            uuid,
  student_id    uuid,
  full_name     text,
  avatar_path   text,
  day           date,
  done          boolean,
  note          text,
  workout       text,
  created_at    timestamptz,
  updated_at    timestamptz,
  photos        jsonb,
  like_count    bigint,
  comment_count bigint,
  liked_by_me   boolean
)
language sql stable security definer set search_path = public as $$
  select d.id, d.student_id, p.full_name, p.avatar_path,
         d.day, d.done, d.note,
         nullif(btrim(pl.plan_days -> ((extract(dow from d.day)::int + 1) % 7) ->> 'workout'), ''),
         d.created_at, d.updated_at,
         coalesce((select jsonb_agg(ph.path order by ph.position, ph.created_at)
                     from public.activity_photos ph where ph.log_id = d.id), '[]'::jsonb),
         (select count(*) from public.activity_likes l where l.log_id = d.id),
         (select count(*) from public.activity_comments c where c.log_id = d.id),
         exists (select 1 from public.activity_likes l
                  where l.log_id = d.id and l.user_id = auth.uid())
    from public.day_logs d
    join public.profiles p on p.id = d.student_id
    left join public.plans pl
           on pl.student_id = d.student_id and pl.week_start = public._week_sat(d.day)
   where public._is_member()
     and (p_user is null or d.student_id = p_user)
     and (p_log  is null or d.id = p_log)
     and (p_before     is null or d.created_at < p_before)
     and (p_before_day is null or d.day < p_before_day)
     and (d.done
          or coalesce(btrim(d.note), '') <> ''
          or exists (select 1 from public.activity_photos ph where ph.log_id = d.id))
   order by
     case when p_user is not null then d.day end desc nulls last,
     d.created_at desc
   limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
revoke execute on function public.activity_list(uuid, uuid, timestamptz, date, int) from public, anon;
grant  execute on function public.activity_list(uuid, uuid, timestamptz, date, int) to authenticated;

drop function if exists public.activity_thread(uuid);
create or replace function public.activity_thread(p_log uuid)
returns table (
  id uuid, body text, created_at timestamptz,
  author_id uuid, author_name text, author_avatar text, author_role text
)
language sql stable security definer set search_path = public as $$
  select c.id, c.body, c.created_at, c.author_id, p.full_name, p.avatar_path, p.role
    from public.activity_comments c
    join public.profiles p on p.id = c.author_id
   where c.log_id = p_log and public._is_member()
   order by c.created_at;
$$;
revoke execute on function public.activity_thread(uuid) from public, anon;
grant  execute on function public.activity_thread(uuid) to authenticated;

drop function if exists public.activity_likers(uuid);
create or replace function public.activity_likers(p_log uuid)
returns table (id uuid, full_name text, avatar_path text, liked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.avatar_path, l.created_at
    from public.activity_likes l
    join public.profiles p on p.id = l.user_id
   where l.log_id = p_log and public._is_member()
   order by l.created_at desc;
$$;
revoke execute on function public.activity_likers(uuid) from public, anon;
grant  execute on function public.activity_likers(uuid) to authenticated;

-- ---------- a runner's profile: header and stats in one call ----------
--
-- "Planned" counts days of the plan with a workout written, up to today, so
-- completion is done-of-planned rather than done-of-seven.

drop function if exists public.member_profile(uuid);
drop function if exists public.member_profile(uuid, date);
-- p_year_start: 1 Farvardin of the current Persian year, worked out by the
-- client (Postgres has no Persian calendar). Falls back to 1 January.
create or replace function public.member_profile(p_user uuid, p_year_start date default null)
returns table (
  id            uuid,
  full_name     text,
  avatar_path   text,
  role          text,
  training_goal text,
  pr_10k        text,
  joined_at     timestamptz,
  done_total    bigint,
  done_week     bigint,
  done_4w       bigint,
  done_year     bigint,
  planned_4w    bigint,
  done_planned_4w bigint,
  photo_count   bigint,
  done_days     date[]          -- last 53 weeks of ticked days, for streak and grid
)
language sql stable security definer set search_path = public as $$
  with me as (
    select p.* from public.profiles p
     where p.id = p_user
       and public._is_member()
       and (p.status = 'approved' or p.role = 'coach')
  ),
  logs as (
    select d.* from public.day_logs d where d.student_id = p_user and d.done
  ),
  planned as (
    select (pl.week_start + i)::date as day
      from public.plans pl
      cross join generate_series(0, 6) as i
     where pl.student_id = p_user
       and pl.week_start >= public._week_sat(current_date) - 28
       and (pl.week_start + i) between public._week_sat(current_date) - 21 and current_date
       and coalesce(btrim(pl.plan_days -> i ->> 'workout'), '') <> ''
  )
  select me.id, me.full_name, me.avatar_path, me.role, me.training_goal, me.pr_10k, me.created_at,
         (select count(*) from logs),
         (select count(*) from logs where day >= public._week_sat(current_date)),
         (select count(*) from logs where day >= public._week_sat(current_date) - 21 and day <= current_date),
         (select count(*) from logs where day >= coalesce(p_year_start, date_trunc('year', current_date)::date)),
         (select count(*) from planned),
         (select count(*) from planned pd join logs l on l.day = pd.day),
         (select count(*) from public.activity_photos ph where ph.student_id = p_user),
         coalesce((select array_agg(day order by day) from logs
                    where day >= public._week_sat(current_date) - 7 * 52), '{}')
    from me;
$$;
revoke execute on function public.member_profile(uuid, date) from public, anon;
grant  execute on function public.member_profile(uuid, date) to authenticated;

-- ---------- notifications ----------

-- A comment: to the runner, and to everyone else already in that thread.
create or replace function public._on_activity_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name  text;
  v_owner uuid;
begin
  select full_name into v_name from public.profiles where id = new.author_id;
  select student_id into v_owner from public.day_logs where id = new.log_id;

  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  select distinct t.uid, 'activity_comment',
         coalesce(nullif(btrim(v_name), ''), 'یکی از اعضا'),
         left(new.body, 140),
         '/app/activity?id=' || new.log_id,
         new.author_id
    from (
      select v_owner as uid
      union
      select c.author_id from public.activity_comments c where c.log_id = new.log_id
    ) t
   where t.uid is not null and t.uid <> new.author_id;
  return new;
end;
$$;
drop trigger if exists notify_activity_comment on public.activity_comments;
create trigger notify_activity_comment after insert on public.activity_comments
  for each row execute function public._on_activity_comment();

-- A note from a runner, to the coach — so Salar hears about it instead of
-- having to go looking. Only when the note is new or changed and not empty.
create or replace function public._on_day_note() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  if coalesce(btrim(new.note), '') = '' then return new; end if;
  if tg_op = 'UPDATE' and coalesce(btrim(old.note), '') = btrim(new.note) then return new; end if;

  select full_name into v_name from public.profiles where id = new.student_id;

  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  select c.id, 'activity_note',
         coalesce(nullif(btrim(v_name), ''), 'یکی از اعضا'),
         left(new.note, 140),
         '/app/activity?id=' || new.id,
         new.student_id
    from public.profiles c
   where c.role = 'coach' and c.id <> new.student_id;
  return new;
end;
$$;
drop trigger if exists notify_day_note on public.day_logs;
create trigger notify_day_note after insert or update of note on public.day_logs
  for each row execute function public._on_day_note();

-- ---------- announcements land on their own tab ----------
-- /app/news is now the club page and opens on the activity stream; a
-- notification about an announcement should open on the announcements.

create or replace function public._on_announcement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  select full_name into v_name from public.profiles where id = new.author_id;

  perform public._notify_members(
    'announcement',
    coalesce(nullif(btrim(v_name), ''), 'جیران'),
    case when btrim(coalesce(new.body, '')) <> '' then new.body
         when new.photo_path is not null then 'یک عکس فرستاد'
         else 'اطلاعیه‌ی تازه' end,
    '/app/news?tab=news',
    new.author_id,
    new.photo_path);
  return new;
end;
$$;

create or replace function public._on_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  select full_name into v_name from public.profiles where id = new.author_id;

  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  select distinct t.uid, 'comment',
         coalesce(v_name, 'یکی از اعضا') || ' نظر داد',
         left(new.body, 140), '/app/news?tab=news', new.author_id
    from (
      select a.author_id as uid from public.announcements a where a.id = new.announcement_id
      union
      select c.author_id from public.announcement_comments c
       where c.announcement_id = new.announcement_id
    ) t
   where t.uid is not null and t.uid <> new.author_id;

  return new;
end;
$$;

-- ---------- a like, to the runner ----------
-- One per person per activity: unliking and liking again does not buzz the
-- runner a second time.
create or replace function public._on_activity_like() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name  text;
  v_owner uuid;
  v_day   date;
  v_href  text := '/app/activity?id=' || new.log_id;
begin
  select student_id, day into v_owner, v_day from public.day_logs where id = new.log_id;
  if v_owner is null or v_owner = new.user_id then return new; end if;
  if exists (select 1 from public.notifications
              where user_id = v_owner and kind = 'activity_like'
                and actor_id = new.user_id and href = v_href) then
    return new;
  end if;

  select full_name into v_name from public.profiles where id = new.user_id;

  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  values (v_owner, 'activity_like',
          coalesce(nullif(btrim(v_name), ''), 'یکی از اعضا'),
          'تمرینت را پسندید ❤️',
          v_href, new.user_id);
  return new;
end;
$$;
drop trigger if exists notify_activity_like on public.activity_likes;
create trigger notify_activity_like after insert on public.activity_likes
  for each row execute function public._on_activity_like();

-- ---------- who liked it, and the latest comment, on every card ----------
-- Recreated with two more columns: the three most recent likers (faces on
-- the card) and the newest comment (shown under it, Salar's included).
drop function if exists public.activity_list(uuid, uuid, timestamptz, date, int);
create or replace function public.activity_list(
  p_user   uuid        default null,
  p_log    uuid        default null,
  p_before timestamptz default null,
  p_before_day date    default null,
  p_limit  int         default 20
)
returns table (
  id            uuid,
  student_id    uuid,
  full_name     text,
  avatar_path   text,
  day           date,
  done          boolean,
  note          text,
  workout       text,
  created_at    timestamptz,
  updated_at    timestamptz,
  photos        jsonb,
  like_count    bigint,
  comment_count bigint,
  liked_by_me   boolean,
  likers        jsonb,
  last_comment  jsonb
)
language sql stable security definer set search_path = public as $$
  select d.id, d.student_id, p.full_name, p.avatar_path,
         d.day, d.done, d.note,
         nullif(btrim(pl.plan_days -> ((extract(dow from d.day)::int + 1) % 7) ->> 'workout'), ''),
         d.created_at, d.updated_at,
         coalesce((select jsonb_agg(ph.path order by ph.position, ph.created_at)
                     from public.activity_photos ph where ph.log_id = d.id), '[]'::jsonb),
         (select count(*) from public.activity_likes l where l.log_id = d.id),
         (select count(*) from public.activity_comments c where c.log_id = d.id),
         exists (select 1 from public.activity_likes l
                  where l.log_id = d.id and l.user_id = auth.uid()),
         coalesce((select jsonb_agg(jsonb_build_object('id', lp.id, 'full_name', lp.full_name, 'avatar_path', lp.avatar_path))
                     from (select pp.id, pp.full_name, pp.avatar_path
                             from public.activity_likes l join public.profiles pp on pp.id = l.user_id
                            where l.log_id = d.id
                            order by l.created_at desc limit 3) lp), '[]'::jsonb),
         (select jsonb_build_object('id', c.id, 'body', c.body, 'created_at', c.created_at,
                                    'author_id', c.author_id, 'author_name', cp.full_name,
                                    'author_avatar', cp.avatar_path, 'author_role', cp.role)
            from public.activity_comments c join public.profiles cp on cp.id = c.author_id
           where c.log_id = d.id
           order by c.created_at desc limit 1)
    from public.day_logs d
    join public.profiles p on p.id = d.student_id
    left join public.plans pl
           on pl.student_id = d.student_id and pl.week_start = public._week_sat(d.day)
   where public._is_member()
     and (p_user is null or d.student_id = p_user)
     and (p_log  is null or d.id = p_log)
     and (p_before     is null or d.created_at < p_before)
     and (p_before_day is null or d.day < p_before_day)
     and (d.done
          or coalesce(btrim(d.note), '') <> ''
          or exists (select 1 from public.activity_photos ph where ph.log_id = d.id))
   order by
     case when p_user is not null then d.day end desc nulls last,
     d.created_at desc
   limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
revoke execute on function public.activity_list(uuid, uuid, timestamptz, date, int) from public, anon;
grant  execute on function public.activity_list(uuid, uuid, timestamptz, date, int) to authenticated;

-- ---------- notifications with the face of whoever caused them ----------
-- A member cannot read other profiles rows, so the bell reads through this.
drop function if exists public.my_notifications(int);
create or replace function public.my_notifications(p_limit int default 30)
returns table (
  id uuid, kind text, title text, body text, href text, image_path text,
  read_at timestamptz, created_at timestamptz,
  actor_id uuid, actor_name text, actor_avatar text
)
language sql stable security definer set search_path = public as $$
  select n.id, n.kind, n.title, n.body, n.href, n.image_path, n.read_at, n.created_at,
         n.actor_id, a.full_name, a.avatar_path
    from public.notifications n
    left join public.profiles a on a.id = n.actor_id
   where n.user_id = auth.uid()
   order by n.created_at desc
   limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;
revoke execute on function public.my_notifications(int) from public, anon;
grant  execute on function public.my_notifications(int) to authenticated;

-- ============================================================
-- training.sql
-- ============================================================
-- Training numbers: distance, time, effort and feeling on each logged day,
-- and what they add up to — weekly totals, training load, badges, and the
-- load flags on Salar's roster.
--
-- Load is session-RPE (minutes × effort 1–10), the standard measure when
-- there is no heart-rate strap. All four fields are optional: a bare tick
-- still counts as a session, it just carries no kilometres or load.
--
-- Run after activities.sql. Idempotent.

alter table public.day_logs add column if not exists distance_km numeric(6,2);
alter table public.day_logs add column if not exists duration_s  int;
alter table public.day_logs add column if not exists effort      smallint;
alter table public.day_logs add column if not exists feeling     smallint;

do $$ begin
  alter table public.day_logs add constraint day_logs_distance_ok check (distance_km is null or (distance_km > 0 and distance_km <= 400));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.day_logs add constraint day_logs_duration_ok check (duration_s is null or (duration_s > 0 and duration_s <= 172800));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.day_logs add constraint day_logs_effort_ok check (effort is null or effort between 1 and 10);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.day_logs add constraint day_logs_feeling_ok check (feeling is null or feeling between 1 and 5);
exception when duplicate_object then null; end $$;

create or replace function public._load(d public.day_logs) returns int
language sql immutable as $$
  select case when d.duration_s is not null and d.effort is not null
              then round(d.duration_s / 60.0 * d.effort)::int else 0 end;
$$;

-- ---------- activities carry the numbers ----------
drop function if exists public.activity_list(uuid, uuid, timestamptz, date, int);
create or replace function public.activity_list(
  p_user   uuid        default null,
  p_log    uuid        default null,
  p_before timestamptz default null,
  p_before_day date    default null,
  p_limit  int         default 20
)
returns table (
  id            uuid,
  student_id    uuid,
  full_name     text,
  avatar_path   text,
  day           date,
  done          boolean,
  note          text,
  workout       text,
  created_at    timestamptz,
  updated_at    timestamptz,
  photos        jsonb,
  like_count    bigint,
  comment_count bigint,
  liked_by_me   boolean,
  likers        jsonb,
  last_comment  jsonb,
  distance_km   numeric,
  duration_s    int,
  effort        smallint,
  feeling       smallint
)
language sql stable security definer set search_path = public as $$
  select d.id, d.student_id, p.full_name, p.avatar_path,
         d.day, d.done, d.note,
         nullif(btrim(pl.plan_days -> ((extract(dow from d.day)::int + 1) % 7) ->> 'workout'), ''),
         d.created_at, d.updated_at,
         coalesce((select jsonb_agg(ph.path order by ph.position, ph.created_at)
                     from public.activity_photos ph where ph.log_id = d.id), '[]'::jsonb),
         (select count(*) from public.activity_likes l where l.log_id = d.id),
         (select count(*) from public.activity_comments c where c.log_id = d.id),
         exists (select 1 from public.activity_likes l
                  where l.log_id = d.id and l.user_id = auth.uid()),
         coalesce((select jsonb_agg(jsonb_build_object('id', lp.id, 'full_name', lp.full_name, 'avatar_path', lp.avatar_path))
                     from (select pp.id, pp.full_name, pp.avatar_path
                             from public.activity_likes l join public.profiles pp on pp.id = l.user_id
                            where l.log_id = d.id
                            order by l.created_at desc limit 3) lp), '[]'::jsonb),
         (select jsonb_build_object('id', c.id, 'body', c.body, 'created_at', c.created_at,
                                    'author_id', c.author_id, 'author_name', cp.full_name,
                                    'author_avatar', cp.avatar_path, 'author_role', cp.role)
            from public.activity_comments c join public.profiles cp on cp.id = c.author_id
           where c.log_id = d.id
           order by c.created_at desc limit 1),
         d.distance_km, d.duration_s, d.effort, d.feeling
    from public.day_logs d
    join public.profiles p on p.id = d.student_id
    left join public.plans pl
           on pl.student_id = d.student_id and pl.week_start = public._week_sat(d.day)
   where public._is_member()
     and (p_user is null or d.student_id = p_user)
     and (p_log  is null or d.id = p_log)
     and (p_before     is null or d.created_at < p_before)
     and (p_before_day is null or d.day < p_before_day)
     and (d.done
          or coalesce(btrim(d.note), '') <> ''
          or exists (select 1 from public.activity_photos ph where ph.log_id = d.id))
   order by
     case when p_user is not null then d.day end desc nulls last,
     d.created_at desc
   limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
revoke execute on function public.activity_list(uuid, uuid, timestamptz, date, int) from public, anon;
grant  execute on function public.activity_list(uuid, uuid, timestamptz, date, int) to authenticated;

-- ---------- the profile: weeks, load and what the badges need ----------
drop function if exists public.member_profile(uuid);
drop function if exists public.member_profile(uuid, date);
create or replace function public.member_profile(p_user uuid, p_year_start date default null)
returns table (
  id            uuid,
  full_name     text,
  avatar_path   text,
  role          text,
  training_goal text,
  pr_10k        text,
  joined_at     timestamptz,
  done_total    bigint,
  done_week     bigint,
  done_4w       bigint,
  done_year     bigint,
  planned_4w    bigint,
  done_planned_4w bigint,
  photo_count   bigint,
  done_days     date[],
  total_km      numeric,
  longest_km    numeric,
  best_streak   int,
  perfect_weeks int,
  week_longest_km numeric,
  weeks         jsonb           -- last 8 weeks, oldest first
)
language sql stable security definer set search_path = public as $$
  with me as (
    select p.* from public.profiles p
     where p.id = p_user
       and public._is_member()
       and (p.status = 'approved' or p.role = 'coach')
  ),
  logs as (
    select d.* from public.day_logs d where d.student_id = p_user and d.done
  ),
  plan_days as (
    select (pl.week_start + i)::date as day, pl.week_start
      from public.plans pl
      cross join generate_series(0, 6) as i
     where pl.student_id = p_user
       and coalesce(btrim(pl.plan_days -> i ->> 'workout'), '') <> ''
       and coalesce(pl.plan_days -> i ->> 'workout', '') !~* '^\s*(rest|off|استراحت)'
  ),
  planned as (
    select day from plan_days
     where day between public._week_sat(current_date) - 21 and current_date
  ),
  -- Weeks with at least one session, numbered so consecutive ones share a group.
  active_weeks as (
    select distinct public._week_sat(day) as w from logs
  ),
  islands as (
    select w, w - (row_number() over (order by w) * 7)::int as grp from active_weeks
  ),
  -- A past week where every planned session was ticked.
  perfect as (
    select pd.week_start
      from plan_days pd
      left join logs l on l.day = pd.day
     where pd.week_start < public._week_sat(current_date)
     group by pd.week_start
    having count(*) > 0 and count(*) = count(l.id)
  ),
  wk as (
    select (public._week_sat(current_date) - 7 * g)::date as week_start
      from generate_series(0, 7) g
  )
  select me.id, me.full_name, me.avatar_path, me.role, me.training_goal, me.pr_10k, me.created_at,
         (select count(*) from logs),
         (select count(*) from logs where day >= public._week_sat(current_date)),
         (select count(*) from logs where day >= public._week_sat(current_date) - 21 and day <= current_date),
         (select count(*) from logs where day >= coalesce(p_year_start, date_trunc('year', current_date)::date)),
         (select count(*) from planned),
         (select count(*) from planned pd join logs l on l.day = pd.day),
         (select count(*) from public.activity_photos ph where ph.student_id = p_user),
         coalesce((select array_agg(day order by day) from logs
                    where day >= public._week_sat(current_date) - 7 * 52), '{}'),
         coalesce((select sum(distance_km) from logs), 0),
         coalesce((select max(distance_km) from logs), 0),
         coalesce((select max(n)::int from (select count(*) as n from islands group by grp) s), 0),
         (select count(*)::int from perfect),
         coalesce((select max(distance_km) from logs where day >= public._week_sat(current_date)), 0),
         (select jsonb_agg(jsonb_build_object(
                   'week_start', wk.week_start,
                   'sessions',   (select count(*) from logs l where l.day between wk.week_start and wk.week_start + 6),
                   'km',         coalesce((select sum(l.distance_km) from logs l where l.day between wk.week_start and wk.week_start + 6), 0),
                   'minutes',    coalesce((select round(sum(l.duration_s) / 60.0) from logs l where l.day between wk.week_start and wk.week_start + 6), 0),
                   'load',       coalesce((select sum(public._load(l)) from logs l where l.day between wk.week_start and wk.week_start + 6), 0),
                   'planned',    (select count(*) from plan_days pd where pd.week_start = wk.week_start)
                 ) order by wk.week_start)
            from wk)
    from me;
$$;
revoke execute on function public.member_profile(uuid, date) from public, anon;
grant  execute on function public.member_profile(uuid, date) to authenticated;

-- ---------- Salar's roster: this week against the four before ----------
drop function if exists public.coach_roster_load();
create or replace function public.coach_roster_load()
returns table (student_id uuid, load_week int, load_avg4 int, km_week numeric, effort_max smallint)
language sql stable security definer set search_path = public as $$
  with s as (
    select p.id from public.profiles p
     where p.status = 'approved' and p.role <> 'coach' and public.is_coach()
  )
  select s.id,
         coalesce((select sum(public._load(d)) from public.day_logs d
                    where d.student_id = s.id and d.done and d.day >= public._week_sat(current_date)), 0)::int,
         coalesce((select round(sum(public._load(d)) / 4.0) from public.day_logs d
                    where d.student_id = s.id and d.done
                      and d.day >= public._week_sat(current_date) - 28
                      and d.day <  public._week_sat(current_date)), 0)::int,
         coalesce((select sum(d.distance_km) from public.day_logs d
                    where d.student_id = s.id and d.done and d.day >= public._week_sat(current_date)), 0),
         (select max(d.effort) from public.day_logs d
           where d.student_id = s.id and d.done and d.day >= public._week_sat(current_date))
    from s;
$$;
revoke execute on function public.coach_roster_load() from public, anon;
grant  execute on function public.coach_roster_load() to authenticated;

-- ============================================================
-- checkins.sql
-- ============================================================
-- Check-ins and privacy.
--
-- Salar asked to hear how a session went, whether it hurt, and why a session
-- was missed. Pain and reasons for missing are health information, so they
-- live in their own table that only the runner and the coach can read. A
-- note can also be made private: its text moves into the same table and the
-- public day_logs.note is cleared. Comments gain a private flag: a private
-- comment is seen by its author, the runner whose activity it is, and the
-- coach — enforced by RLS, not just hidden in the app.
--
-- Run after training.sql. Idempotent.

-- ---------- who may see private things on a runner's activity ----------
create or replace function public._sees_private(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() = p_student or public.is_coach();
$$;
revoke execute on function public._sees_private(uuid) from public, anon;
grant  execute on function public._sees_private(uuid) to authenticated;

-- ---------- the private half of a day's log ----------
create table if not exists public.log_checkins (
  log_id       uuid primary key references public.day_logs(id) on delete cascade,
  student_id   uuid not null references public.profiles(id) on delete cascade,
  private_note text,
  pain_areas   text[],
  pain_level   smallint check (pain_level is null or pain_level between 1 and 3),
  skip_reason  text check (skip_reason is null or skip_reason in
                 ('sick','injury','work','travel','tired','weather','other')),
  skip_note    text,
  updated_at   timestamptz not null default now()
);

alter table public.log_checkins enable row level security;

drop policy if exists "checkins: own all"    on public.log_checkins;
drop policy if exists "checkins: coach read" on public.log_checkins;

create policy "checkins: own all"
  on public.log_checkins for all
  using (student_id = auth.uid())
  with check (student_id = auth.uid()
          and exists (select 1 from public.day_logs d
                       where d.id = log_id and d.student_id = auth.uid()));

create policy "checkins: coach read"
  on public.log_checkins for select
  using (public.is_coach());

grant select, insert, update, delete on public.log_checkins to authenticated;

-- ---------- private comments ----------
alter table public.activity_comments add column if not exists private boolean not null default false;

drop policy if exists "activity_comments: member read" on public.activity_comments;
create policy "activity_comments: member read"
  on public.activity_comments for select
  using (public._is_member()
     and (not private
          or author_id = auth.uid()
          or public.is_coach()
          or exists (select 1 from public.day_logs d
                      where d.id = log_id and d.student_id = auth.uid())));

-- Visible to the viewer: public, or theirs, or on their activity, or coach.
create or replace function public._comment_visible(c public.activity_comments, p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not c.private or c.author_id = auth.uid() or p_owner = auth.uid() or public.is_coach();
$$;

-- ---------- activities, with the private half for those allowed ----------
drop function if exists public.activity_list(uuid, uuid, timestamptz, date, int);
create or replace function public.activity_list(
  p_user   uuid        default null,
  p_log    uuid        default null,
  p_before timestamptz default null,
  p_before_day date    default null,
  p_limit  int         default 20
)
returns table (
  id            uuid,
  student_id    uuid,
  full_name     text,
  avatar_path   text,
  day           date,
  done          boolean,
  note          text,
  workout       text,
  created_at    timestamptz,
  updated_at    timestamptz,
  photos        jsonb,
  like_count    bigint,
  comment_count bigint,
  liked_by_me   boolean,
  likers        jsonb,
  last_comment  jsonb,
  distance_km   numeric,
  duration_s    int,
  effort        smallint,
  feeling       smallint,
  private_note  text,
  pain_areas    text[],
  pain_level    smallint,
  skip_reason   text,
  skip_note     text
)
language sql stable security definer set search_path = public as $$
  select d.id, d.student_id, p.full_name, p.avatar_path,
         d.day, d.done, d.note,
         nullif(btrim(pl.plan_days -> ((extract(dow from d.day)::int + 1) % 7) ->> 'workout'), ''),
         d.created_at, d.updated_at,
         coalesce((select jsonb_agg(ph.path order by ph.position, ph.created_at)
                     from public.activity_photos ph where ph.log_id = d.id), '[]'::jsonb),
         (select count(*) from public.activity_likes l where l.log_id = d.id),
         (select count(*) from public.activity_comments c
           where c.log_id = d.id and public._comment_visible(c, d.student_id)),
         exists (select 1 from public.activity_likes l
                  where l.log_id = d.id and l.user_id = auth.uid()),
         coalesce((select jsonb_agg(jsonb_build_object('id', lp.id, 'full_name', lp.full_name, 'avatar_path', lp.avatar_path))
                     from (select pp.id, pp.full_name, pp.avatar_path
                             from public.activity_likes l join public.profiles pp on pp.id = l.user_id
                            where l.log_id = d.id
                            order by l.created_at desc limit 3) lp), '[]'::jsonb),
         (select jsonb_build_object('id', c.id, 'body', c.body, 'created_at', c.created_at,
                                    'author_id', c.author_id, 'author_name', cp.full_name,
                                    'author_avatar', cp.avatar_path, 'author_role', cp.role,
                                    'private', c.private)
            from public.activity_comments c join public.profiles cp on cp.id = c.author_id
           where c.log_id = d.id and public._comment_visible(c, d.student_id)
           order by c.created_at desc limit 1),
         d.distance_km, d.duration_s, d.effort, d.feeling,
         ck.private_note, ck.pain_areas, ck.pain_level, ck.skip_reason, ck.skip_note
    from public.day_logs d
    join public.profiles p on p.id = d.student_id
    left join public.plans pl
           on pl.student_id = d.student_id and pl.week_start = public._week_sat(d.day)
    left join public.log_checkins ck
           on ck.log_id = d.id and public._sees_private(d.student_id)
   where public._is_member()
     and (p_user is null or d.student_id = p_user)
     and (p_log  is null or d.id = p_log)
     and (p_before     is null or d.created_at < p_before)
     and (p_before_day is null or d.day < p_before_day)
     and (d.done
          or coalesce(btrim(d.note), '') <> ''
          or exists (select 1 from public.activity_photos ph where ph.log_id = d.id)
          or (ck.log_id is not null and (coalesce(btrim(ck.private_note), '') <> ''
                                         or ck.skip_reason is not null or ck.pain_level is not null)))
   order by
     case when p_user is not null then d.day end desc nulls last,
     d.created_at desc
   limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
revoke execute on function public.activity_list(uuid, uuid, timestamptz, date, int) from public, anon;
grant  execute on function public.activity_list(uuid, uuid, timestamptz, date, int) to authenticated;

drop function if exists public.activity_thread(uuid);
create or replace function public.activity_thread(p_log uuid)
returns table (
  id uuid, body text, created_at timestamptz,
  author_id uuid, author_name text, author_avatar text, author_role text, private boolean
)
language sql stable security definer set search_path = public as $$
  select c.id, c.body, c.created_at, c.author_id, p.full_name, p.avatar_path, p.role, c.private
    from public.activity_comments c
    join public.profiles p on p.id = c.author_id
    join public.day_logs d on d.id = c.log_id
   where c.log_id = p_log and public._is_member()
     and public._comment_visible(c, d.student_id)
   order by c.created_at;
$$;
revoke execute on function public.activity_thread(uuid) from public, anon;
grant  execute on function public.activity_thread(uuid) to authenticated;

-- ---------- notifications ----------

-- A comment: to the runner and the rest of the thread — but a private one
-- only reaches the runner and the coach.
create or replace function public._on_activity_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name  text;
  v_owner uuid;
begin
  select full_name into v_name from public.profiles where id = new.author_id;
  select student_id into v_owner from public.day_logs where id = new.log_id;

  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  select distinct t.uid, 'activity_comment',
         coalesce(nullif(btrim(v_name), ''), 'یکی از اعضا') || case when new.private then ' 🔒' else '' end,
         left(new.body, 140),
         '/app/activity?id=' || new.log_id,
         new.author_id
    from (
      select v_owner as uid
      union
      select c.author_id from public.activity_comments c
       where c.log_id = new.log_id and not new.private
      union
      select pr.id from public.profiles pr where new.private and pr.role = 'coach'
    ) t
   where t.uid is not null and t.uid <> new.author_id;
  return new;
end;
$$;

-- The private half: tell the coach about pain, a reason for missing, or a
-- private note — once per change, never for the coach's own edits.
create or replace function public._on_checkin() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_body text;
  pain_labels constant jsonb := '{"knee":"زانو","ankle":"مچ پا","shin":"ساق","calf":"پشت ساق","thigh":"ران","hip":"لگن","back":"کمر","foot":"کف پا","other":"جای دیگر"}';
  skip_labels constant jsonb := '{"sick":"بیماری","injury":"درد / آسیب","work":"کار","travel":"سفر","tired":"خستگی","weather":"آب‌وهوا","other":"دلیل دیگر"}';
  levels constant text[] := array['کم','متوسط','زیاد'];
begin
  if tg_op = 'UPDATE'
     and old.private_note is not distinct from new.private_note
     and old.pain_areas   is not distinct from new.pain_areas
     and old.pain_level   is not distinct from new.pain_level
     and old.skip_reason  is not distinct from new.skip_reason
     and old.skip_note    is not distinct from new.skip_note then
    return new;
  end if;

  v_body := concat_ws(' · ',
    case when new.pain_level is not null and (tg_op = 'INSERT' or old.pain_level is distinct from new.pain_level
                                              or old.pain_areas is distinct from new.pain_areas)
         then 'درد ' || levels[new.pain_level] ||
              coalesce(' (' || (select string_agg(coalesce(pain_labels ->> a, a), '، ') from unnest(new.pain_areas) a) || ')', '')
    end,
    case when new.skip_reason is not null and (tg_op = 'INSERT' or old.skip_reason is distinct from new.skip_reason
                                               or old.skip_note is distinct from new.skip_note)
         then 'نیامد: ' || coalesce(skip_labels ->> new.skip_reason, new.skip_reason) ||
              coalesce(' — ' || nullif(btrim(new.skip_note), ''), '')
    end,
    case when coalesce(btrim(new.private_note), '') <> ''
              and (tg_op = 'INSERT' or old.private_note is distinct from new.private_note)
         then '🔒 ' || btrim(new.private_note)
    end);

  if coalesce(v_body, '') = '' then return new; end if;

  select full_name into v_name from public.profiles where id = new.student_id;
  insert into public.notifications (user_id, kind, title, body, href, actor_id)
  select c.id, case when new.pain_level is not null then 'activity_pain' else 'activity_note' end,
         coalesce(nullif(btrim(v_name), ''), 'یکی از اعضا'),
         left(v_body, 140),
         '/app/activity?id=' || new.log_id,
         new.student_id
    from public.profiles c
   where c.role = 'coach' and c.id <> new.student_id;
  return new;
end;
$$;
drop trigger if exists notify_checkin on public.log_checkins;
create trigger notify_checkin after insert or update on public.log_checkins
  for each row execute function public._on_checkin();

-- ---------- Salar's roster: who reported pain this week ----------
drop function if exists public.coach_roster_load();
create or replace function public.coach_roster_load()
returns table (student_id uuid, load_week int, load_avg4 int, km_week numeric, effort_max smallint,
               pain_week smallint, skipped_week int)
language sql stable security definer set search_path = public as $$
  with s as (
    select p.id from public.profiles p
     where p.status = 'approved' and p.role <> 'coach' and public.is_coach()
  )
  select s.id,
         coalesce((select sum(public._load(d)) from public.day_logs d
                    where d.student_id = s.id and d.done and d.day >= public._week_sat(current_date)), 0)::int,
         coalesce((select round(sum(public._load(d)) / 4.0) from public.day_logs d
                    where d.student_id = s.id and d.done
                      and d.day >= public._week_sat(current_date) - 28
                      and d.day <  public._week_sat(current_date)), 0)::int,
         coalesce((select sum(d.distance_km) from public.day_logs d
                    where d.student_id = s.id and d.done and d.day >= public._week_sat(current_date)), 0),
         (select max(d.effort) from public.day_logs d
           where d.student_id = s.id and d.done and d.day >= public._week_sat(current_date)),
         (select max(ck.pain_level) from public.log_checkins ck join public.day_logs d on d.id = ck.log_id
           where d.student_id = s.id and d.day >= public._week_sat(current_date)),
         (select count(*)::int from public.log_checkins ck join public.day_logs d on d.id = ck.log_id
           where d.student_id = s.id and ck.skip_reason is not null and d.day >= public._week_sat(current_date))
    from s;
$$;
revoke execute on function public.coach_roster_load() from public, anon;
grant  execute on function public.coach_roster_load() to authenticated;

-- ============================================================
-- game.sql
-- ============================================================
-- The game: XP, a streak with a weekly freeze, the weekly league, and the
-- 07:00 reminder. Everything is derived from what runners already log
-- (day_logs, log_checkins, activity_photos, plans), so there is no ledger to
-- drift out of step: editing a log changes its XP, and that is the truth.
--
-- XP for a ticked day:
--   10  the session
--   +5  it was a planned session (not an extra)
--   +5  it has details (distance, or time and effort)
--   +3  it has a photo
--   +2  it has a note or a check-in
-- Streak: planned sessions kept in a row. A day with nothing planned is
-- neutral; an extra session counts. One missed planned day per week is
-- forgiven by a freeze (Duolingo's "streak freeze"); a second breaks it.
-- Today can only add to a streak, never break it.
--
-- Run after checkins.sql. Idempotent.

-- ---------- was a day planned (a real session, not rest)? ----------
create or replace function public._planned(p_user uuid, p_day date) returns text
language sql stable security definer set search_path = public as $$
  select w from (
    select nullif(btrim(pl.plan_days -> ((extract(dow from p_day)::int + 1) % 7) ->> 'workout'), '') as w
      from public.plans pl
     where pl.student_id = p_user and pl.week_start = public._week_sat(p_day)
  ) x
  where w is not null and w !~* '^\s*(rest|off|استراحت)';
$$;

-- ---------- XP between two dates ----------
create or replace function public._xp(p_user uuid, p_from date, p_to date) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(
           10
         + case when public._planned(p_user, d.day) is not null then 5 else 0 end
         + case when d.distance_km is not null or (d.duration_s is not null and d.effort is not null) then 5 else 0 end
         + case when exists (select 1 from public.activity_photos ph where ph.log_id = d.id) then 3 else 0 end
         + case when coalesce(btrim(d.note), '') <> ''
                  or exists (select 1 from public.log_checkins ck where ck.log_id = d.id
                              and (coalesce(btrim(ck.private_note), '') <> '' or ck.pain_level is not null))
                then 2 else 0 end
         ), 0)::int
    from public.day_logs d
   where d.student_id = p_user and d.done and d.day between p_from and p_to;
$$;

-- ---------- the streak, walked forward through history ----------
create or replace function public._streak(p_user uuid,
  out streak int, out best int, out freezes_left int, out frozen_days date[])
language plpgsql stable security definer set search_path = public as $$
declare
  d        date;
  start    date;
  planned_days date[];
  done_days    date[];
  used     date[] := '{}';   -- week_starts whose freeze is spent
  run      int := 0;
begin
  best := 0; frozen_days := '{}';
  select least((select min(day) from public.day_logs where student_id = p_user),
               (select min(week_start) from public.plans where student_id = p_user))
    into start;
  if start is null then streak := 0; freezes_left := 1; return; end if;
  start := greatest(start, current_date - 400);

  -- Two reads, then the walk is in memory: the league runs this per runner.
  select coalesce(array_agg((pl.week_start + i)::date), '{}') into planned_days
    from public.plans pl cross join generate_series(0, 6) i
   where pl.student_id = p_user
     and pl.week_start >= start - 6
     and coalesce(btrim(pl.plan_days -> i ->> 'workout'), '') <> ''
     and (pl.plan_days -> i ->> 'workout') !~* '^\s*(rest|off|استراحت)';
  select coalesce(array_agg(dl.day), '{}') into done_days
    from public.day_logs dl where dl.student_id = p_user and dl.done and dl.day >= start;

  d := start;
  while d <= current_date loop
    if d = any(done_days) then
      run := run + 1;
    elsif d = any(planned_days) and d < current_date then
      if not (public._week_sat(d) = any(used)) then
        used := used || public._week_sat(d);
        frozen_days := frozen_days || d;
      else
        run := 0;
      end if;
    end if;
    best := greatest(best, run);
    d := d + 1;
  end loop;

  streak := run;
  freezes_left := case when public._week_sat(current_date) = any(used) then 0 else 1 end;
end;
$$;

-- ---------- one runner's game ----------
create or replace function public._game(p_user uuid)
returns table (xp_total int, xp_week int, streak int, best_streak int, freezes_left int, frozen_days date[])
language sql stable security definer set search_path = public as $$
  select public._xp(p_user, date '2000-01-01', current_date),
         public._xp(p_user, public._week_sat(current_date), public._week_sat(current_date) + 6),
         s.streak, s.best, s.freezes_left, s.frozen_days
    from public._streak(p_user) s;
$$;

drop function if exists public.member_game(uuid);
create or replace function public.member_game(p_user uuid)
returns table (xp_total int, xp_week int, streak int, best_streak int, freezes_left int, frozen_days date[])
language sql stable security definer set search_path = public as $$
  select g.* from public._game(p_user) g where public._is_member();
$$;
revoke execute on function public.member_game(uuid) from public, anon;
grant  execute on function public.member_game(uuid) to authenticated;

-- ---------- the weekly league ----------
-- This week's XP for every runner. Resets itself each Saturday because the
-- window moves; nothing is stored.
drop function if exists public.league_week();
create or replace function public.league_week()
returns table (id uuid, full_name text, avatar_path text, xp_week int, xp_total int, streak int)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.avatar_path,
         public._xp(p.id, public._week_sat(current_date), public._week_sat(current_date) + 6),
         public._xp(p.id, date '2000-01-01', current_date),
         (public._streak(p.id)).streak
    from public.profiles p
   where p.status = 'approved' and p.role <> 'coach' and public._is_member()
   order by 4 desc, 5 desc, p.full_name nulls last;
$$;
revoke execute on function public.league_week() from public, anon;
grant  execute on function public.league_week() to authenticated;

-- ---------- reminders: opt-out per runner ----------
alter table public.profiles add column if not exists reminders boolean not null default true;
grant update (reminders) on public.profiles to authenticated;

-- Persian digits for numbers inside a message.
create or replace function public._fa(n int) returns text
language sql immutable as $$
  select translate(n::text, '0123456789', '۰۱۲۳۴۵۶۷۸۹');
$$;

-- ---------- the 07:00 nudge ----------
-- Only for a planned session that is not ticked yet; never on a rest day.
-- Playful, Duolingo-style, rotating so it does not read the same twice.
create or replace function public._morning_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  r       record;
  w       text;
  y       text;
  y_done  boolean;
  y_why   boolean;
  g       record;
  first   text;
  body    text;
  n       int := 0;
  pick    int;
begin
  for r in
    select p.id, p.full_name from public.profiles p
     where p.status = 'approved' and p.role <> 'coach' and p.reminders
  loop
    w := public._planned(r.id, current_date);
    continue when w is null;
    continue when exists (select 1 from public.day_logs d
                           where d.student_id = r.id and d.day = current_date and d.done);

    first := coalesce(nullif(split_part(btrim(coalesce(r.full_name, '')), ' ', 1), ''), 'قهرمان');
    w := left(split_part(w, E'\n', 1), 60);
    y := public._planned(r.id, current_date - 1);
    select coalesce(bool_or(d.done), false) into y_done
      from public.day_logs d where d.student_id = r.id and d.day = current_date - 1;
    select exists (select 1 from public.log_checkins ck join public.day_logs d on d.id = ck.log_id
                    where d.student_id = r.id and d.day = current_date - 1 and ck.skip_reason is not null)
      into y_why;
    select * into g from public._game(r.id);
    pick := floor(random() * 5)::int;

    if y is not null and not y_done and (current_date - 1) = any(g.frozen_days) then
      body := '🧊 دیروز جا موند ولی فریز زنجیره‌ات رو نجات داد! امروز دیگه نه: ' || w;
    elsif y is not null and not y_done and not y_why then
      body := (array[
        'دیروز جا موند 😢 جیران ناراحته… امروز جبرانش کن: ',
        'دیروز غیبت داشتی 👀 امروز برگرد سر خط: ',
        'یه روز از دست رفت، دو روز نه! امروز: '
      ])[1 + pick % 3] || w;
    elsif g.streak >= 3 then
      body := (array[
        '🔥 زنجیره‌ی ' || public._fa(g.streak) || ' تایی‌ات داره نگاهت می‌کنه. امروز: ',
        'صبح بخیر ' || first || '! ' || public._fa(g.streak) || ' جلسه پشت سر هم 🔥 بیا ' || public._fa(g.streak + 1) || 'ش کنیم: ',
        'جیران 🦌 حساب زنجیره‌ات رو داره (' || public._fa(g.streak) || '). امروز: '
      ])[1 + pick % 3] || w;
    else
      body := (array[
        'صبح بخیر ' || first || '! 🦌 امروز: ',
        'غزال‌ها صبح زود می‌دوند… امروز تو برنامه‌ات: ',
        'جیران منتظرته 🦌 امروز: ',
        'یه تمرین خوب امروز، یه خودِ بهتر فردا 💪 ',
        'کفش‌ها رو بپوش ' || first || '! امروز: '
      ])[1 + pick] || w;
    end if;

    insert into public.notifications (user_id, kind, title, body, href)
    values (r.id, 'reminder', 'جیران 🦌', left(body, 140), '/app');
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public._morning_reminders() from public, anon, authenticated;

-- 07:00 Tehran = 03:30 UTC (Iran has not changed clocks since 2022).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'jeyrun-morning-reminders';
    perform cron.schedule('jeyrun-morning-reminders', '30 3 * * *', 'select public._morning_reminders()');
  end if;
end $$;

-- ============================================================
-- To grant coach access to ANY OTHER email later:
--   1. Add the email to _is_bootstrap_coach() above
--   2. Re-run this whole file (safe — everything is idempotent)
-- ============================================================
