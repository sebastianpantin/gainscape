create extension if not exists pgtap with schema extensions;
create schema if not exists tests;
revoke all on schema tests from public, anon, authenticated;

create or replace function tests.create_user(username text, confirmed boolean default true)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at, created_at, updated_at)
  values (
    gen_random_uuid(),
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    create_user.username || '@example.test',
    jsonb_build_object('username', create_user.username, 'timezone', 'UTC'),
    case when create_user.confirmed then now() end,
    now(),
    now()
  )
  returning id;
$$;

create or replace function tests.create_user_with_display_name(username text, display_name text)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at, created_at, updated_at)
  values (
    gen_random_uuid(),
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    create_user_with_display_name.username || '@example.test',
    jsonb_build_object(
      'username', create_user_with_display_name.username,
      'display_name', create_user_with_display_name.display_name,
      'timezone', 'UTC'),
    now(),
    now(),
    now()
  )
  returning id;
$$;

create or replace function tests.authenticate_as(user_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  select
    set_config('request.jwt.claims', json_build_object('sub', authenticate_as.user_id, 'role', 'authenticated')::text, true),
    set_config('role', 'authenticated', true);
$$;

create or replace function tests.add_session(user_id uuid, started_at timestamptz)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  insert into public.sessions
    (id, user_id, started_at, ended_at, local_date, timezone, balance_version, derived_balance_version, summary)
  values (
    gen_random_uuid(),
    add_session.user_id,
    add_session.started_at,
    add_session.started_at,
    (add_session.started_at at time zone 'UTC')::date,
    'UTC',
    2,
    2,
    '{}'::jsonb
  )
  returning id;
$$;

create or replace function tests.add_event(
  user_id uuid,
  session_id uuid,
  event_key text,
  type public.event_type,
  payload jsonb
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  insert into public.events (user_id, session_id, event_key, type, occurred_at, payload)
  select add_event.user_id, s.id, add_event.event_key, add_event.type, s.ended_at, add_event.payload
  from public.sessions s
  where s.id = add_event.session_id
  returning id;
$$;

create or replace function tests.make_friends(a uuid, b uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.friendships (requester_id, addressee_id, status, responded_at)
  values (make_friends.a, make_friends.b, 'accepted', now());
$$;

create or replace function tests.give_everything(owner uuid, friend uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  session_id uuid := tests.add_session(give_everything.owner, now() - interval '1 day');
  friend_session_id uuid := tests.add_session(give_everything.friend, now() - interval '1 day');
  set_id uuid := gen_random_uuid();
  lift uuid;
  bodyweight_lift uuid;
  skill uuid;
  custom_id uuid := gen_random_uuid();
  program_id uuid := gen_random_uuid();
  day_id uuid := gen_random_uuid();
  table_id uuid;
  roll_id uuid := gen_random_uuid();
  item uuid;
  gear_item uuid;
  friend_event uuid;
  enrollment_id uuid := gen_random_uuid();
  completed_quest uuid := gen_random_uuid();
  started_quest uuid := gen_random_uuid();
begin
  select e.id into lift from public.exercises e where e.key is not null and e.load_type = 'external' order by e.key limit 1;
  select e.id into bodyweight_lift from public.exercises e where e.key is not null and e.load_type = 'bodyweight' order by e.key limit 1;
  select es.skill_id into skill from public.exercise_skills es where es.exercise_id = lift order by es.skill_id limit 1;
  select dt.id into table_id from public.drop_tables dt order by dt.key limit 1;
  select i.id into item from public.items i where i.kind <> 'scroll' order by i.key limit 1;

  insert into public.sets
    (id, session_id, user_id, exercise_id, position, weight_kg, effective_load_kg, reps, rir_source, effective_reps, xp_awarded)
  values (set_id, session_id, give_everything.owner, lift, 0, 60, 60, 5, 'default', 5, 10);
  insert into public.set_skill_xp (set_id, skill_id, user_id, xp) values (set_id, skill, give_everything.owner, 10);
  insert into public.user_skills (user_id, skill_id, xp) values (give_everything.owner, skill, 10);
  insert into public.exercise_maxes (user_id, exercise_id, e1rm_kg) values (give_everything.owner, lift, 70);
  insert into public.rep_maxes (user_id, exercise_id, reps, load_kg, achieved_at)
  values (give_everything.owner, lift, 5, 60, now());
  insert into public.bodyweight_rep_records (user_id, exercise_id, max_reps, achieved_at)
  values (give_everything.owner, bodyweight_lift, 12, now());
  update public.profile_private set bodyweight_kg = 80 where user_id = give_everything.owner;
  insert into public.cardio_records (user_id, exercise_id, kind, value, achieved_at)
  select give_everything.owner, e.id, 'distance', 5000, now() from public.exercises e where e.key = 'running';
  insert into public.pinned_exercises (user_id, exercise_id, position) values (give_everything.owner, lift, 0);
  insert into public.exercise_notes (user_id, exercise_id, body) values (give_everything.owner, lift, 'Seat 4');
  insert into public.weekly_goals (user_id, effective_from, goal)
  values (give_everything.owner, date_trunc('week', now())::date, 3);
  insert into public.lift_goals (user_id, exercise_id, target_kg, reps) values (give_everything.owner, lift, 100, 5);
  insert into public.garmin_activities (user_id, started_at, outcome, session_id, garmin_type)
  values (give_everything.owner, date_trunc('second', now()), 'imported', session_id, 'running');
  insert into public.garmin_exercise_picks (user_id, category, exercise_id)
  values (give_everything.owner, 'bench_press', lift);
  insert into public.exercises (id, owner_user_id, name, load_type, equipment)
  values (custom_id, give_everything.owner, 'Test custom lift', 'external', 'other');
  insert into public.exercise_skills (exercise_id, skill_id, share_bp) values (custom_id, skill, 10000);
  insert into public.programs (id, owner_user_id, name) values (program_id, give_everything.owner, 'Test program');
  insert into public.program_days (id, program_id, position, name) values (day_id, program_id, 0, 'Day A');
  insert into public.program_day_exercises (day_id, position, exercise_id, target_sets, target_reps_min, target_reps_max)
  values (day_id, 0, lift, 3, 5, 8);
  insert into public.program_templates (key, version, name, definition, owner_user_id, source_program_id)
  values ('custom_' || replace(program_id::text, '-', ''), 1, 'Test program',
          private.compiled_program_definition(program_id, 'custom_' || replace(program_id::text, '-', ''), 1),
          give_everything.owner, program_id);
  insert into public.deleted_sessions (id, user_id, started_at) values (gen_random_uuid(), give_everything.owner, now());
  insert into public.loot_rolls
    (id, user_id, session_id, set_id, kind, local_date, roll_index, drop_table_id, chance, hit, loot_version)
  values (roll_id, give_everything.owner, session_id, set_id, 'regular', current_date, 0, table_id, 0.5, true, 1);
  insert into public.drops (user_id, loot_roll_id, session_id, set_id, item_id, quantity, source)
  values (give_everything.owner, roll_id, session_id, set_id, item, 1, 'regular');
  insert into public.item_ledger (user_id, item_id, delta, reason, ref_id)
  values (give_everything.owner, item, 1, 'drop', roll_id);
  insert into public.user_items (user_id, item_id, quantity) values (give_everything.owner, item, 1);
  select i.id into gear_item from public.items i where i.kind = 'gear' and i.id <> item order by i.key limit 1;
  insert into public.user_items (user_id, item_id, quantity) values (give_everything.owner, gear_item, 1);
  insert into public.user_loadout (user_id, slot, item_id)
  select give_everything.owner, i.gear_slot, i.id from public.items i where i.id = gear_item;
  insert into public.crafts (user_id, recipe_id) select give_everything.owner, r.id from public.recipes r order by r.key limit 1;
  insert into public.drop_luck (user_id, drop_table_id) values (give_everything.owner, table_id);
  perform tests.add_event(give_everything.owner, session_id, 'level:strength', 'level_up', '{"skill": "strength", "from": 9, "to": 10}');
  friend_event := tests.add_event(give_everything.friend, friend_session_id, 'level:strength', 'level_up', '{"skill": "strength", "from": 9, "to": 10}');
  perform tests.make_friends(give_everything.owner, give_everything.friend);
  insert into public.reactions (event_id, user_id) values (friend_event, give_everything.owner);
  insert into private.rate_limit_hits (bucket, subject, window_start, hits)
  values ('gz_minute', give_everything.owner, date_trunc('minute', now()), 1);
  insert into public.program_enrollments
    (id, user_id, template_key, template_version, unit, options, lift_bindings, inputs, rounding)
  select enrollment_id, give_everything.owner, t.key, t.version, 'kg', '{}', '{}', '{}',
         '{"increment": 2.5, "mode": "nearest", "barWeight": 20}'
  from public.program_templates t where t.key = 'madcow_5x5' and t.version = 1;
  insert into public.program_enrollment_events (enrollment_id, kind, payload)
  values (enrollment_id, 'skip_day', '{"position": {"week": 1, "day": "mon"}}');
  insert into public.quests (id, key, name, description, quest_points, sort_order, definition)
  values
    (completed_quest, 'test_done_' || replace(completed_quest::text, '-', ''),
     'Done ' || replace(completed_quest::text, '-', ''), 'A completed test quest.', 1, 1000,
     '{"requiredLevels": [], "requiredQuestIds": [], "steps": [{"kind": "record", "exerciseId": null}], "rewardXp": {}}'),
    (started_quest, 'test_started_' || replace(started_quest::text, '-', ''),
     'Started ' || replace(started_quest::text, '-', ''), 'A started test quest.', 1, 1001,
     '{"requiredLevels": [], "requiredQuestIds": [], "steps": [{"kind": "record", "exerciseId": null}], "rewardXp": {}}');
  insert into public.quest_progress (user_id, quest_id) values (give_everything.owner, started_quest);
  insert into public.quest_completions
    (user_id, quest_id, started_at, session_id, anchor_started_at, anchor_session_id, quest_points)
  select give_everything.owner, completed_quest, s.started_at, s.id, s.started_at, s.id, 1
  from public.sessions s where s.id = session_id;
  insert into public.quest_completion_xp (user_id, quest_id, skill_id, xp)
  values (give_everything.owner, completed_quest, skill, 100);
  insert into public.diary_claims (user_id, title_key) values (give_everything.owner, 'iron_easy');
  update public.profiles set title_key = 'iron_easy' where id = give_everything.owner;
end;
$$;

revoke all on all functions in schema tests from public, anon, authenticated;

select plan(7);
select has_function('tests', 'create_user', array['text', 'boolean']);
select has_function('tests', 'create_user_with_display_name', array['text', 'text']);
select has_function('tests', 'authenticate_as', array['uuid']);
select has_function('tests', 'add_session', array['uuid', 'timestamp with time zone']);
select has_function('tests', 'add_event', array['uuid', 'uuid', 'text', 'public.event_type', 'jsonb']);
select has_function('tests', 'make_friends', array['uuid', 'uuid']);
select has_function('tests', 'give_everything', array['uuid', 'uuid']);
select * from finish();
