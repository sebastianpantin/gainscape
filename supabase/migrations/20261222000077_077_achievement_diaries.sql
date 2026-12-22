create table public.diary_claims (
  user_id uuid not null references public.profiles (id) on delete cascade,
  title_key text not null constraint diary_title_key_format check (title_key ~ '^[a-z]+_(easy|medium|hard|elite)$'),
  claimed_at timestamptz not null default now(),
  primary key (user_id, title_key)
);

alter table public.diary_claims enable row level security;
grant select on public.diary_claims to authenticated;
create policy "read own diary claims" on public.diary_claims
  for select to authenticated using (user_id = (select auth.uid()));

alter table public.profiles
  add column title_key text,
  add constraint profiles_title_is_claimed foreign key (id, title_key)
    references public.diary_claims (user_id, title_key) on delete set null (title_key);

grant update (title_key) on public.profiles to authenticated;

insert into private.rate_limit_rules (bucket, max_hits, window_seconds) values
  ('diary_claim_hour', 60, 3600);

create function private.diary_facts(subject uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with own_sessions as materialized (
    select s.id, s.local_date, s.summary, s.enrollment_id, s.program_position
    from public.sessions s
    where s.user_id = diary_facts.subject and not s.history_only
  ),
  own_sets as materialized (
    select st.session_id, st.exercise_id, st.weight_kg, st.reps, st.duration_s, st.distance_m
    from public.sets st
    where st.user_id = diary_facts.subject and not st.is_warmup
  ),
  training_dates as (
    select distinct own_sessions.local_date from own_sessions
  ),
  bodyweights as materialized (
    select d.local_date,
           coalesce(
             (select b.bodyweight_kg from public.bodyweight_entries b
              where b.user_id = diary_facts.subject and b.logged_on <= d.local_date
              order by b.logged_on desc limit 1),
             (select b.bodyweight_kg from public.bodyweight_entries b
              where b.user_id = diary_facts.subject and b.logged_on > d.local_date
              order by b.logged_on limit 1),
             (select p.bodyweight_kg from public.profile_private p where p.user_id = diary_facts.subject)
           ) as bodyweight_kg
    from training_dates d
  ),
  built_in_sets as materialized (
    select e.key as exercise, e.modality, own_sets.weight_kg, own_sets.reps, own_sets.duration_s,
           own_sets.distance_m, b.bodyweight_kg
    from own_sets
    join own_sessions on own_sessions.id = own_sets.session_id
    join bodyweights b on b.local_date = own_sessions.local_date
    join public.exercises e on e.id = own_sets.exercise_id
    where e.key is not null
  ),
  load_ratios as (
    select x.exercise, least(x.reps, 10) as reps, round(max(x.weight_kg / x.bodyweight_kg), 4) as ratio
    from built_in_sets x
    where x.reps is not null and x.weight_kg > 0 and x.bodyweight_kg is not null
    group by x.exercise, least(x.reps, 10)
  ),
  most_reps as (
    select x.exercise, max(x.reps) as reps from built_in_sets x where x.reps is not null group by x.exercise
  ),
  longest_holds as (
    select x.exercise, max(x.duration_s) as seconds
    from built_in_sets x
    where x.modality = 'lift' and x.duration_s is not null
    group by x.exercise
  ),
  longest_distances as (
    select x.exercise, max(x.distance_m) as metres
    from built_in_sets x
    where x.modality = 'cardio' and x.distance_m is not null
    group by x.exercise
  ),
  program_workouts as (
    select e.id as enrollment_id, e.template_key, own_sessions.program_position ->> 'cycle' as cycle,
           count(distinct own_sessions.program_position)::int as workouts
    from own_sessions
    join public.program_enrollments e on e.id = own_sessions.enrollment_id
    group by e.id, e.template_key, own_sessions.program_position ->> 'cycle'
  )
  select jsonb_build_object(
    'bodyweightKnown',
      exists (select 1 from public.bodyweight_entries b where b.user_id = diary_facts.subject)
      or exists (
        select 1 from public.profile_private p
        where p.user_id = diary_facts.subject and p.bodyweight_kg is not null),
    'loadRatios', coalesce(
      (select jsonb_agg(jsonb_build_object('exercise', r.exercise, 'reps', r.reps, 'ratio', r.ratio)
                        order by r.exercise, r.reps) from load_ratios r),
      '[]'::jsonb),
    'mostReps', coalesce((select jsonb_object_agg(r.exercise, r.reps) from most_reps r), '{}'::jsonb),
    'longestHoldS', coalesce((select jsonb_object_agg(h.exercise, h.seconds) from longest_holds h), '{}'::jsonb),
    'longestDistanceM', coalesce(
      (select jsonb_object_agg(d.exercise, d.metres) from longest_distances d), '{}'::jsonb),
    'counts', jsonb_build_object(
      'sessions', (select count(*) from own_sessions),
      'trainingWeeks', (select count(distinct date_trunc('week', d.local_date::timestamp)) from training_dates d),
      'cardioSessions', (
        select count(distinct own_sets.session_id)
        from own_sets
        join own_sessions on own_sessions.id = own_sets.session_id
        join public.exercise_skills es on es.exercise_id = own_sets.exercise_id
        join public.skills k on k.id = es.skill_id and k.key = 'endurance'),
      'records', (
        select coalesce(sum(jsonb_array_length(own_sessions.summary -> 'prs')), 0)
        from own_sessions where jsonb_typeof(own_sessions.summary -> 'prs') = 'array'),
      'challengesPassed', (
        select count(*) from own_sessions where own_sessions.summary -> 'challenge' -> 'passed' = 'true'::jsonb),
      'questPoints', (
        select coalesce(sum(q.quest_points), 0) from public.quest_completions q
        where q.user_id = diary_facts.subject),
      'pets', (
        select count(*) from public.user_items u join public.items i on i.id = u.item_id
        where u.user_id = diary_facts.subject and i.kind = 'pet' and u.quantity > 0),
      'programWorkouts', (
        select coalesce(max(t.workouts), 0)
        from (select sum(w.workouts) as workouts from program_workouts w group by w.enrollment_id) t)),
    'skillXp', (
      select coalesce(jsonb_object_agg(k.key, coalesce(us.xp, 0)), '{}'::jsonb)
      from public.skills k
      left join public.user_skills us on us.skill_id = k.id and us.user_id = diary_facts.subject),
    'gearTiers', coalesce(
      (select jsonb_agg(distinct i.tier) from public.user_items u join public.items i on i.id = u.item_id
       where u.user_id = diary_facts.subject and i.kind = 'gear'),
      '[]'::jsonb),
    'programCycleWorkouts', coalesce(
      (select jsonb_object_agg(c.template_key, c.workouts)
       from (select w.template_key, max(w.workouts) as workouts from program_workouts w
             where w.cycle is not null group by w.template_key) c),
      '{}'::jsonb));
$$;

revoke execute on function private.diary_facts(uuid) from public, anon, authenticated;

create function public.diary_facts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null or not private.account_active(caller) then
    raise exception 'not_authenticated' using errcode = 'insufficient_privilege';
  end if;
  return private.diary_facts(caller);
end;
$$;

revoke execute on function public.diary_facts() from public, anon;
grant execute on function public.diary_facts() to authenticated;

create or replace function public.get_profile(target uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  result jsonb;
begin
  if caller is null or not private.account_active(caller) then
    raise exception 'not_authenticated' using errcode = 'insufficient_privilege';
  end if;
  if not private.can_view_user(caller, get_profile.target) then
    return null;
  end if;

  select jsonb_build_object(
    'userId', p.id,
    'username', p.username,
    'displayName', p.display_name,
    'bio', p.bio,
    'trainingFocus', p.training_focus,
    'trainingSince', p.training_since,
    'badgeColor', p.badge_color,
    'titleKey', p.title_key,
    'joinedAt', p.created_at,
    'showWeights', p.show_weights,
    'relation', case when p.id = caller then 'self' else 'friend' end,
    'friendsSince', (
      select f.responded_at from public.friendships f
      where p.id <> caller and f.status = 'accepted'
        and ((f.requester_id = caller and f.addressee_id = p.id) or (f.requester_id = p.id and f.addressee_id = caller))),
    'skillXp', (
      select jsonb_object_agg(s.key, coalesce(us.xp, 0) order by s.sort_order)
      from public.skills s
      left join public.user_skills us on us.skill_id = s.id and us.user_id = p.id),
    'collection', (
      select jsonb_build_object('filledSlots', c.filled_slots, 'totalSlots', c.total_slots)
      from private.collection_counts(p.id) c),
    'questPoints', (
      select coalesce(sum(qc.quest_points), 0)::int from public.quest_completions qc where qc.user_id = p.id)
  ) into result
  from public.profiles p
  where p.id = get_profile.target;
  return result;
end;
$$;

revoke execute on function public.get_profile(uuid) from public, anon;
grant execute on function public.get_profile(uuid) to authenticated;

create or replace function public.reset_account_data(confirmation text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if confirmation is distinct from 'RESET' then
    raise exception 'confirmation_mismatch' using errcode = 'P0001';
  end if;
  perform 1 from public.profiles p where p.id = caller for update;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;
  perform private.take_rate_limit('reset_account_hour', caller);
  insert into private.account_resets (transaction_id, user_id) values (pg_catalog.pg_current_xact_id(), caller);

  delete from public.reactions where user_id = caller;
  delete from public.events where user_id = caller;
  delete from public.quest_completion_xp where user_id = caller;
  delete from public.quest_completions where user_id = caller;
  delete from public.quest_progress where user_id = caller;
  delete from public.diary_claims where user_id = caller;
  delete from public.garmin_activities where user_id = caller;
  delete from public.garmin_exercise_picks where user_id = caller;
  insert into public.deleted_sessions (id, user_id, started_at)
  select s.id, s.user_id, s.started_at from public.sessions s where s.user_id = caller
  on conflict (id) do nothing;
  delete from public.sessions where user_id = caller;
  delete from public.user_skills where user_id = caller;
  delete from public.exercise_maxes where user_id = caller;
  delete from public.rep_maxes where user_id = caller;
  delete from public.bodyweight_rep_records where user_id = caller;
  delete from public.cardio_records where user_id = caller;
  delete from public.bodyweight_entries where user_id = caller;
  delete from public.exercise_notes where user_id = caller;
  delete from public.weekly_goals where user_id = caller;
  delete from public.lift_goals where user_id = caller;
  delete from public.program_enrollments where user_id = caller;
  delete from public.user_loadout where user_id = caller;
  delete from public.crafts where user_id = caller;
  delete from public.user_items where user_id = caller;
  delete from public.item_ledger where user_id = caller;
  delete from public.drops where user_id = caller;
  delete from public.drop_luck where user_id = caller;
  delete from public.loot_rolls where user_id = caller;

  delete from private.account_resets r where r.transaction_id = pg_catalog.pg_current_xact_id();
end;
$$;

revoke execute on function public.reset_account_data(text) from public, anon, service_role;
grant execute on function public.reset_account_data(text) to authenticated;
