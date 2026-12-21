begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select tests.create_user('recap_owner') as owner \gset
select tests.create_user('recap_stranger') as stranger \gset

create function pg_temp.add_recap_set(session uuid, owner uuid, load numeric, reps int, warmup boolean)
returns void language sql as $$
  insert into public.sets
    (id, session_id, user_id, exercise_id, position, weight_kg, effective_load_kg, reps, is_warmup, rir_source, effective_reps, xp_awarded)
  select gen_random_uuid(), add_recap_set.session, add_recap_set.owner, e.id,
         (select count(*)::int from public.sets x where x.session_id = add_recap_set.session),
         add_recap_set.load, add_recap_set.load, add_recap_set.reps, add_recap_set.warmup, 'default', 0, 0
  from public.exercises e where e.key = 'barbell_bench_press';
$$;

select tests.add_session(:'owner', '2026-09-27 08:00+00') as too_old \gset
select tests.add_session(:'owner', '2026-09-28 08:00+00') as week_before \gset
select tests.add_session(:'owner', '2026-10-05 08:00+00') as monday \gset
select tests.add_session(:'owner', '2026-10-11 08:00+00') as sunday \gset
select tests.add_session(:'owner', '2026-10-12 08:00+00') as too_new \gset

update public.sessions set summary = jsonb_build_object(
  'xpBySkill', jsonb_build_object('chest', 120),
  'levelUps', jsonb_build_array(jsonb_build_object('skill', 'chest', 'from', 1, 'to', 2)),
  'quests', jsonb_build_object('levelUps', jsonb_build_array(jsonb_build_object('skill', 'arms', 'from', 3, 'to', 4))),
  'prs', jsonb_build_array(jsonb_build_object('kind', 'rep_max', 'exerciseId', 'x')))
where id = :'monday';
select pg_temp.add_recap_set(:'monday', :'owner', 60, 5, false);
select pg_temp.add_recap_set(:'monday', :'owner', 40, 8, true);
select s.id as record_set from public.sets s where s.session_id = :'monday' and not s.is_warmup \gset
update public.sessions
set summary = jsonb_set(summary, '{prs,0,setId}', to_jsonb(:'record_set'::text))
where id = :'monday';

select has_function('public', 'weekly_recap', array['date'], 'weekly_recap exists');
select ok(
  has_function_privilege('authenticated', 'public.weekly_recap(date)', 'execute')
    and not has_function_privilege('anon', 'public.weekly_recap(date)', 'execute')
    and not has_function_privilege('public', 'public.weekly_recap(date)', 'execute'),
  'only authenticated may read a weekly recap'
);
select is(
  (select p.prosecdef from pg_proc p where p.oid = 'public.weekly_recap(date)'::regprocedure),
  false,
  'weekly_recap runs as the caller'
);
select is(
  (select p.provolatile from pg_proc p where p.oid = 'public.weekly_recap(date)'::regprocedure),
  's',
  'weekly_recap is stable'
);

select tests.authenticate_as(:'owner');
select is(
  (select jsonb_agg(entry -> 'local_date') from jsonb_array_elements(public.weekly_recap('2026-10-05')) entry),
  '["2026-09-28", "2026-10-05", "2026-10-11"]'::jsonb,
  'the week and the week before it, Monday to Sunday, oldest first'
);
select is(
  public.weekly_recap('2026-10-08'),
  public.weekly_recap('2026-10-05'),
  'any day of a week reads that Monday week'
);
select is(
  public.weekly_recap('2026-10-05') -> 1,
  jsonb_build_object(
    'local_date', '2026-10-05',
    'history_only', false,
    'xp_by_skill', jsonb_build_object('chest', 120),
    'volume_kg', 300,
    'level_ups', jsonb_build_array(jsonb_build_object('skill', 'chest', 'from', 1, 'to', 2)),
    'prs', jsonb_build_array(
      jsonb_build_object('kind', 'rep_max', 'exerciseId', 'x', 'setId', :'record_set')),
    'record_loads', jsonb_build_object(:'record_set', 60),
    'drops', '[]'::jsonb),
  'a workout carries XP, working volume, level-ups and records, without the quest level-ups a replay never rewrites'
);
select is(
  public.weekly_recap('2026-10-05') -> 2,
  jsonb_build_object(
    'local_date', '2026-10-11',
    'history_only', false,
    'xp_by_skill', '{}'::jsonb,
    'volume_kg', 0,
    'level_ups', '[]'::jsonb,
    'prs', '[]'::jsonb,
    'record_loads', '{}'::jsonb,
    'drops', '[]'::jsonb),
  'a workout without sets or summary is empty, not missing'
);
reset role;

select tests.authenticate_as(:'stranger');
select is(
  public.weekly_recap('2026-10-05'),
  '[]'::jsonb,
  'a stranger reads none of the owner''s week'
);
reset role;

select * from finish();
rollback;
