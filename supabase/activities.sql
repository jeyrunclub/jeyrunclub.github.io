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
