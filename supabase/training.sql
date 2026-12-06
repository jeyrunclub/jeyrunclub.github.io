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
