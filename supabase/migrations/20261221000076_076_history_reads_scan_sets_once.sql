create or replace function public.exercise_strength_state(as_of timestamptz, window_days integer)
returns table (exercise_id uuid, window_max numeric, fallback_max numeric)
language sql
stable
set search_path = ''
as $$
  with own_sessions as materialized (
    select s.id, s.started_at
    from public.sessions s
    where s.user_id = (select auth.uid())
      and not s.history_only
      and s.started_at < as_of
  ),
  own_sets as materialized (
    select st.session_id, st.exercise_id, st.is_warmup,
           coalesce(st.e1rm_candidate_kg, st.reps_capacity_candidate) as candidate
    from public.sets st
    where st.user_id = (select auth.uid())
  ),
  prior as (
    select own_sets.exercise_id, own_sessions.id as session_id, own_sessions.started_at, own_sets.is_warmup,
           own_sets.candidate
    from own_sets
    join own_sessions on own_sessions.id = own_sets.session_id
  ),
  trained as (
    select distinct prior.exercise_id, prior.started_at
    from prior
    where not prior.is_warmup
  ),
  gaps as (
    select trained.exercise_id, trained.started_at,
           trained.started_at - lag(trained.started_at) over (
             partition by trained.exercise_id order by trained.started_at
           ) > make_interval(days => window_days) as follows_a_break
    from trained
  ),
  trained_without_a_break as materialized (
    select gaps.exercise_id,
           coalesce(max(gaps.started_at) filter (where gaps.follows_a_break), '-infinity'::timestamptz) as since
    from gaps
    group by gaps.exercise_id
    having as_of - max(gaps.started_at) <= make_interval(days => window_days)
  ),
  latest_session_with_candidates as (
    select distinct on (prior.exercise_id) prior.exercise_id, prior.session_id, prior.started_at
    from prior
    where prior.candidate is not null
    order by prior.exercise_id, prior.started_at desc, prior.session_id desc
  ),
  fallback_session as (
    select latest.exercise_id, latest.session_id
    from latest_session_with_candidates latest
    join trained_without_a_break unbroken
      on unbroken.exercise_id = latest.exercise_id and latest.started_at >= unbroken.since
  )
  select prior.exercise_id,
         max(prior.candidate) filter (where as_of - prior.started_at <= make_interval(days => window_days)),
         max(prior.candidate) filter (
           where (prior.exercise_id, prior.session_id) in (
             select fallback.exercise_id, fallback.session_id from fallback_session fallback
           )
         )
  from prior
  group by prior.exercise_id
  having bool_or(not prior.is_warmup);
$$;

revoke execute on function public.exercise_strength_state(timestamptz, int) from public, anon;
grant execute on function public.exercise_strength_state(timestamptz, int) to authenticated;

create or replace function public.workout_bodyweights()
returns table (local_date date, bodyweight_kg numeric)
language sql
stable
set search_path = ''
as $$
  with loaded_sets as materialized (
    select s.session_id, s.position, s.effective_load_kg - s.weight_kg as bodyweight_kg
    from public.sets s
    join public.exercises e on e.id = s.exercise_id
    where s.user_id = (select auth.uid())
      and e.load_type in ('bodyweight', 'bodyweight_plus')
      and s.effective_load_kg > s.weight_kg
  ),
  own_sessions as materialized (
    select se.id, se.local_date, se.started_at
    from public.sessions se
    where se.user_id = (select auth.uid())
      and not se.history_only
  )
  select distinct on (own_sessions.local_date) own_sessions.local_date, loaded_sets.bodyweight_kg
  from loaded_sets
  join own_sessions on own_sessions.id = loaded_sets.session_id
  order by own_sessions.local_date, own_sessions.started_at desc, loaded_sets.position;
$$;

revoke execute on function public.workout_bodyweights() from public, anon;
grant execute on function public.workout_bodyweights() to authenticated;

create or replace function public.weekly_exercise_sets(weeks integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with first_week as (
    select date_trunc('week', now() at time zone p.timezone)::date
      - 7 * (least(greatest(weekly_exercise_sets.weeks, 1), 52) - 1) as monday
    from public.profile_private p
    where p.user_id = (select auth.uid())
  ),
  own_sessions as materialized (
    select s.id, s.local_date
    from public.sessions s
    where s.user_id = (select auth.uid())
      and s.local_date >= (select monday from first_week)
  ),
  working_sets as materialized (
    select st.session_id, st.exercise_id
    from public.sets st
    where st.user_id = (select auth.uid())
      and not st.is_warmup
  ),
  week_sets as (
    select date_trunc('week', own_sessions.local_date::timestamp)::date as week_start, working_sets.exercise_id,
           count(*)::int as sets
    from own_sessions
    join working_sets on working_sets.session_id = own_sessions.id
    group by 1, 2
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object('week_start', w.week_start, 'exercise_id', w.exercise_id, 'sets', w.sets)
      order by w.week_start, w.exercise_id),
    '[]'::jsonb)
  from week_sets w;
$$;

revoke execute on function public.weekly_exercise_sets(int) from public, anon;
grant execute on function public.weekly_exercise_sets(int) to authenticated;
