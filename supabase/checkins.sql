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
