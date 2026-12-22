begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

select tests.create_user('dy_owner') as owner \gset
select tests.create_user('dy_friend') as friend \gset
select tests.create_user('dy_stranger') as stranger \gset
select tests.make_friends(:'owner', :'friend');

create function pg_temp.add_lift(session uuid, exercise text, weight numeric, rep_count int, warmup boolean default false)
returns void language sql as $$
  insert into public.sets
    (id, session_id, user_id, exercise_id, position, weight_kg, effective_load_kg, reps, is_warmup, rir_source,
     effective_reps, xp_awarded)
  select gen_random_uuid(), s.id, s.user_id, e.id,
         (select count(*)::int from public.sets x where x.session_id = s.id),
         add_lift.weight, add_lift.weight, add_lift.rep_count, add_lift.warmup, 'default', 0, 0
  from public.exercises e, public.sessions s
  where e.key = add_lift.exercise and s.id = add_lift.session;
$$;

create function pg_temp.add_run(session uuid, metres numeric)
returns void language sql as $$
  insert into public.sets
    (id, session_id, user_id, exercise_id, position, duration_s, counted_work_s, distance_m, rir_source, effective_reps, xp_awarded)
  select gen_random_uuid(), s.id, s.user_id, e.id,
         (select count(*)::int from public.sets x where x.session_id = s.id), 1800, 1800, add_run.metres, 'default', 0, 0
  from public.exercises e, public.sessions s
  where e.key = 'running' and s.id = add_run.session;
$$;

create function pg_temp.add_hang(session uuid, seconds int)
returns void language sql as $$
  insert into public.sets
    (id, session_id, user_id, exercise_id, position, weight_kg, effective_load_kg, duration_s, rir_source, effective_reps, xp_awarded)
  select gen_random_uuid(), s.id, s.user_id, e.id,
         (select count(*)::int from public.sets x where x.session_id = s.id), 0, 80, add_hang.seconds, 'default', 0, 0
  from public.exercises e, public.sessions s
  where e.key = 'dead_hang' and s.id = add_hang.session;
$$;

create function pg_temp.facts(owner uuid) returns jsonb language sql as $$ select private.diary_facts(facts.owner) $$;

select policies_are('public', 'diary_claims', array['read own diary claims'], 'claims are read by their owner only');
select is(pg_temp.facts(:'owner') ->> 'bodyweightKnown', 'false', 'no bodyweight is known at the start');
select is(pg_temp.facts(:'owner') -> 'counts' ->> 'sessions', '0', 'no workouts are counted at the start');
select is(
  (select count(*)::int from jsonb_object_keys(pg_temp.facts(:'owner') -> 'skillXp')),
  (select count(*)::int from public.skills),
  'every skill is listed, also one without XP'
);

select tests.add_session(:'owner', '2026-09-07 08:00+00') as early \gset
select tests.add_session(:'owner', '2026-10-05 08:00+00') as late \gset
select tests.add_session(:'owner', '2026-10-06 08:00+00') as history \gset
update public.sessions set history_only = true where id = :'history';
select pg_temp.add_lift(:'early', 'barbell_bench_press', 60, 12);
select pg_temp.add_lift(:'late', 'barbell_bench_press', 80, 5);
select pg_temp.add_lift(:'late', 'barbell_bench_press', 200, 5, true);
select pg_temp.add_lift(:'history', 'barbell_bench_press', 300, 5);
select pg_temp.add_lift(:'late', 'pull_up', 0, 9);
select pg_temp.add_run(:'late', 5000);
select pg_temp.add_run(:'early', 3000);
select pg_temp.add_hang(:'late', 45);

select is(pg_temp.facts(:'owner') -> 'loadRatios', '[]'::jsonb, 'without a bodyweight no lift has a ratio');

insert into public.bodyweight_entries (user_id, logged_on, bodyweight_kg)
values (:'owner', '2026-09-20', 100), (:'owner', '2026-10-01', 80), (:'owner', '2026-10-20', 160);

select is(pg_temp.facts(:'owner') ->> 'bodyweightKnown', 'true', 'a bodyweight entry makes the bodyweight known');
select is(
  pg_temp.facts(:'owner') -> 'loadRatios',
  '[{"exercise": "barbell_bench_press", "reps": 5, "ratio": 1.0000},
    {"exercise": "barbell_bench_press", "reps": 10, "ratio": 0.6000}]'::jsonb,
  'each lift is measured against the bodyweight of its day, or the first one after it, without warm-ups and history'
);
select is(pg_temp.facts(:'owner') -> 'mostReps' ->> 'pull_up', '9', 'the most reps in one set are kept per exercise');
select is(
  (pg_temp.facts(:'owner') -> 'longestDistanceM' ->> 'running')::numeric, 5000::numeric, 'the longest run is kept'
);
select is(pg_temp.facts(:'owner') -> 'longestHoldS', '{"dead_hang": 45}'::jsonb, 'holds are kept, cardio bouts are not');
select is(pg_temp.facts(:'owner') -> 'counts' ->> 'sessions', '2', 'history-only workouts are not counted');
select is(pg_temp.facts(:'owner') -> 'counts' ->> 'trainingWeeks', '2', 'training weeks are counted once each');
select is(pg_temp.facts(:'owner') -> 'counts' ->> 'cardioSessions', '2', 'workouts with cardio are counted once each');

update public.sessions
set summary = '{"prs": [{}, {}], "challenge": {"passed": true}}' where id = :'late';
update public.sessions set summary = '{"prs": [{}], "challenge": {"passed": false}}' where id = :'early';
select is(pg_temp.facts(:'owner') -> 'counts' ->> 'records', '3', 'records are counted over all workouts');
select is(pg_temp.facts(:'owner') -> 'counts' ->> 'challengesPassed', '1', 'only passed challenges are counted');

insert into public.program_enrollments (user_id, template_key, template_version, unit, options, lift_bindings, inputs, rounding)
select :'owner', t.key, t.version, 'kg', '{}', '{}', '{}', '{}'
from public.program_templates t where t.key = 'five_three_one' order by t.version desc limit 1
returning id as enrollment \gset
update public.sessions
set enrollment_id = :'enrollment', program_position = '{"cycle": 1, "week": 1, "day": "squat"}' where id = :'early';
update public.sessions
set enrollment_id = :'enrollment', program_position = '{"cycle": 1, "week": 1, "day": "squat"}' where id = :'late';
select is(
  pg_temp.facts(:'owner') -> 'programCycleWorkouts', '{"five_three_one": 1}'::jsonb,
  'a day logged twice counts once in its cycle'
);
update public.sessions set program_position = '{"cycle": 2, "week": 1, "day": "squat"}' where id = :'late';
select is(
  pg_temp.facts(:'owner') -> 'programCycleWorkouts', '{"five_three_one": 1}'::jsonb,
  'two cycles are not added up'
);
select is(pg_temp.facts(:'owner') -> 'counts' ->> 'programWorkouts', '2', 'a program counts its workouts over all cycles');

insert into public.user_items (user_id, item_id, quantity)
select :'owner', i.id, 0 from public.items i where i.kind = 'gear' and i.tier = 'tempered' order by i.key limit 1;
select is(pg_temp.facts(:'owner') -> 'gearTiers', '["tempered"]'::jsonb, 'gear spent on an upgrade still counts');
insert into public.user_items (user_id, item_id, quantity)
select :'owner', i.id, 1 from public.items i where i.kind = 'pet' order by i.key limit 1;
select is(pg_temp.facts(:'owner') -> 'counts' ->> 'pets', '1', 'a pet counts');
select is(pg_temp.facts(:'stranger') -> 'counts' ->> 'sessions', '0', 'another user has none of it');

select throws_ok(
  format('insert into public.diary_claims (user_id, title_key) values (%L, ''iron_mythic'')', :'owner'),
  '23514', null, 'a claimed title names a diary and a tier'
);
insert into public.diary_claims (user_id, title_key) values (:'owner', 'iron_easy');
select throws_ok(
  format('insert into public.diary_claims (user_id, title_key) values (%L, ''iron_easy'')', :'owner'),
  '23505', null, 'a title is claimed once'
);

select ok(
  not has_function_privilege('authenticated', 'private.diary_facts(uuid)', 'execute'),
  'a client cannot ask for the facts of any user'
);
select ok(not has_function_privilege('anon', 'public.diary_facts()', 'execute'), 'a signed-out caller has no facts');

select tests.authenticate_as(:'owner');
select is(public.diary_facts() -> 'counts' ->> 'sessions', '2', 'the owner reads their own facts');
select is((select count(*)::int from public.diary_claims), 1, 'the owner reads their claims');
select throws_ok(
  format('insert into public.diary_claims (user_id, title_key) values (%L, ''iron_elite'')', :'owner'),
  '42501', null, 'a client cannot claim by writing the table'
);
select throws_ok(
  format('delete from public.diary_claims where user_id = %L', :'owner'), '42501', null, 'a client cannot delete a claim'
);
select lives_ok(
  format('update public.profiles set title_key = ''iron_easy'' where id = %L', :'owner'), 'a claimed title can be worn'
);
select throws_ok(
  format('update public.profiles set title_key = ''iron_elite'' where id = %L', :'owner'),
  '23503', null, 'a title that is not claimed cannot be worn'
);
reset role;

select tests.authenticate_as(:'friend');
select is(public.get_profile(:'owner') ->> 'titleKey', 'iron_easy', 'a friend sees the title');
select is((select count(*)::int from public.diary_claims), 0, 'a friend reads none of the claims');
reset role;

select tests.authenticate_as(:'stranger');
select is(public.get_profile(:'owner'), null, 'a stranger does not see the profile');
select throws_ok(
  format('update public.profiles set title_key = ''iron_easy'' where id = %L', :'stranger'),
  '23503', null, 'a title someone else claimed cannot be worn'
);
reset role;

select is(
  (select max_hits from private.rate_limit_rules where bucket = 'diary_claim_hour'), 60,
  'claiming is limited to sixty an hour'
);

select tests.authenticate_as(:'owner');
select public.reset_account_data('RESET');
reset role;
select is((select count(*)::int from public.diary_claims where user_id = :'owner'), 0, 'a reset wipes the claims');
select is((select title_key from public.profiles where id = :'owner'), null, 'a reset takes the title off');

insert into public.diary_claims (user_id, title_key) values (:'owner', 'iron_easy');
update public.profiles set title_key = 'iron_easy' where id = :'owner';
select lives_ok(format('delete from auth.users where id = %L', :'owner'), 'an account that wears a title can be deleted');

select * from finish();
rollback;
