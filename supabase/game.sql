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
