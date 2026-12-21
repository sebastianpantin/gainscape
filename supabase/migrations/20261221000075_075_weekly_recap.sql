create function public.weekly_recap(week_start date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with recap_week as (
    select date_trunc('week', weekly_recap.week_start::timestamp)::date as monday
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'local_date', s.local_date,
        'history_only', s.history_only,
        'xp_by_skill', coalesce(s.summary -> 'xpBySkill', '{}'::jsonb),
        'volume_kg', coalesce(
          (select sum(st.effective_load_kg * st.reps)
           from public.sets st
           where st.session_id = s.id and not st.is_warmup),
          0),
        'level_ups', coalesce(s.summary -> 'levelUps', '[]'::jsonb),
        'prs', coalesce(s.summary -> 'prs', '[]'::jsonb),
        'record_loads', coalesce(
          (select jsonb_object_agg(st.id, st.effective_load_kg)
           from public.sets st
           where st.session_id = s.id
             and st.effective_load_kg is not null
             and st.id::text in (select pr ->> 'setId' from jsonb_array_elements(s.summary -> 'prs') pr)),
          '{}'::jsonb),
        'drops', coalesce(
          (select jsonb_agg(
             jsonb_build_object('name', i.name, 'rarity', i.rarity, 'kind', i.kind) order by d.created_at, d.id)
           from public.drops d
           join public.items i on i.id = d.item_id
           where d.session_id = s.id and d.user_id = s.user_id and d.revoked_at is null),
          '[]'::jsonb))
      order by s.local_date, s.started_at),
    '[]'::jsonb)
  from public.sessions s
  cross join recap_week w
  where s.user_id = (select auth.uid())
    and s.local_date between w.monday - 7 and w.monday + 6;
$$;

revoke execute on function public.weekly_recap(date) from public, anon;
grant execute on function public.weekly_recap(date) to authenticated;
