import type { Read } from '../batch.ts';
import { type DbRow, isoTimestamp, type Transaction } from '../db.ts';
import {
  type BalanceConfig,
  challengeRunFromStored,
  decodeStoredSet,
  effortInputFromStored,
  gearLoadoutFromStored,
  type RecordHistoryRow,
  type SessionInput,
  type SessionKey,
  type SetInput,
  type StoredSet,
  STORED_SET_COLUMNS,
  type StoredSetColumnRow,
  storedSetColumnsOf,
} from '../domain/index.ts';
import { staleDerivedSession } from './sessions.ts';

const JOINED_SET_COLUMNS = STORED_SET_COLUMNS.map((column) => `st.${column}`);

function replayableSet(stored: StoredSet, cfg: BalanceConfig): SetInput {
  const identity = { id: stored.id, exerciseId: stored.exerciseId, position: stored.position, pain: stored.pain };
  const effort = effortInputFromStored(stored.effortInputType, stored.effortValue, cfg);
  if (stored.kind === 'cardio') {
    const { durationS, distanceM, interval } = stored;
    return { ...identity, kind: 'cardio', durationS, distanceM, interval, effort };
  }
  const recordedEffectiveLoadKg = stored.effectiveLoadKg;
  if (stored.kind === 'hold') {
    const { weightKg, durationS, distanceM } = stored;
    return { ...identity, kind: 'hold', weightKg, durationS, distanceM, effort, recordedEffectiveLoadKg };
  }
  const { weightKg, reps, isWarmup } = stored;
  return { ...identity, weightKg, reps, isWarmup, effort, recordedEffectiveLoadKg };
}

export function replayableSessionsRead(
  tx: Transaction,
  userId: string,
  from: SessionKey | null,
  cfg: BalanceConfig,
): Read<SessionInput[]> {
  const query = tx`
    select s.id as session_id, s.started_at, s.gear_loadout, s.challenge, ${tx(JOINED_SET_COLUMNS)}
    from public.sessions s
    join public.sets st on st.session_id = s.id
    where s.user_id = ${userId} and not s.history_only
      ${from === null ? tx`` : tx`and (s.started_at, s.id) >= (${from.startedAt}::timestamptz, ${from.id}::uuid)`}
    order by s.started_at, s.id, st.position`;
  return {
    query,
    parse: (rows) => {
      const sessions = new Map<string, SessionInput>();
      for (const row of rows) {
        const session: SessionInput = sessions.get(row.session_id) ?? {
          id: row.session_id,
          startedAt: isoTimestamp(row.started_at),
          sets: [],
          gearLoadout: gearLoadoutFromStored(row.gear_loadout),
          challenge: challengeRunFromStored(row.challenge),
        };
        session.sets.push(replayableSet(decodeStoredSet(storedSetColumnsOf(row as StoredSetColumnRow)), cfg));
        sessions.set(row.session_id, session);
      }
      return [...sessions.values()];
    },
  };
}

function recordHistoryRow(row: DbRow): RecordHistoryRow {
  const stored = decodeStoredSet(storedSetColumnsOf(row as StoredSetColumnRow));
  const identity = {
    exerciseId: stored.exerciseId,
    session: { id: row.session_id, startedAt: isoTimestamp(row.started_at) },
    setId: stored.id,
    position: stored.position,
  };
  if (stored.kind === 'lift') return { ...identity, weightKg: stored.weightKg, reps: stored.reps };
  if (stored.kind === 'hold') {
    const { effectiveLoadKg, durationS, distanceM } = stored;
    return { ...identity, kind: 'hold', effectiveLoadKg, durationS, distanceM };
  }
  const { durationS, distanceM, interval } = stored;
  return { ...identity, kind: 'cardio', durationS, distanceM, interval };
}

export function recordHistoryRead(
  tx: Transaction,
  userId: string,
  exerciseIds: readonly string[],
  before: SessionKey,
): Read<RecordHistoryRow[]> {
  const query = tx`
    select *
    from (
      select s.id as session_id, s.started_at, ${tx(JOINED_SET_COLUMNS)},
             max(st.weight_kg) over (
               partition by st.exercise_id, st.reps
               order by s.started_at, s.id, st.position
               rows between unbounded preceding and 1 preceding
             ) as heaviest_before_kg
      from public.sets st
      join public.sessions s on s.id = st.session_id
      where s.user_id = ${userId}
        and st.user_id = ${userId}
        and not s.history_only
        and not st.is_warmup
        and st.exercise_id = any(${exerciseIds as string[]}::uuid[])
        and (s.started_at, s.id) < (${before.startedAt}::timestamptz, ${before.id}::uuid)
    ) as performed
    where reps is null or heaviest_before_kg is null or weight_kg > heaviest_before_kg`;
  return { query, parse: (rows) => rows.map(recordHistoryRow) };
}

function xpBySkill(rows: readonly DbRow[]): Record<string, number> {
  return Object.fromEntries(rows.map((row) => [row.skill_id, Number(row.xp)]));
}

export function priorSkillXpSumsRead(
  tx: Transaction,
  userId: string,
  before: SessionKey,
): Read<Record<string, number>> {
  const query = tx`
    with earned as (
      select x.skill_id, sum(x.xp) as xp, count(*) as sets
      from public.set_skill_xp x
      where x.user_id = ${userId}
      group by x.skill_id
    ),
    earned_elsewhere as (
      select x.skill_id, sum(x.xp) as xp, count(*) as sets
      from public.sessions s
      join public.sets st on st.session_id = s.id
      join public.set_skill_xp x on x.set_id = st.id
      where s.user_id = ${userId}
        and (s.history_only or (s.started_at, s.id) >= (${before.startedAt}::timestamptz, ${before.id}::uuid))
      group by x.skill_id
    )
    select earned.skill_id, (earned.xp - coalesce(elsewhere.xp, 0))::bigint as xp
    from earned
    left join earned_elsewhere elsewhere on elsewhere.skill_id = earned.skill_id
    where earned.sets > coalesce(elsewhere.sets, 0)`;
  return { query, parse: xpBySkill };
}

export function skillXpRead(tx: Transaction, userId: string): Read<Record<string, number>> {
  return { query: tx`select skill_id, xp from public.user_skills where user_id = ${userId}`, parse: xpBySkill };
}

export function laterSessionsRead(tx: Transaction, userId: string, key: SessionKey): Read<boolean> {
  const query = tx`
    select exists (
      select 1 from public.sessions s
      where s.user_id = ${userId}
        and not s.history_only
        and (s.started_at, s.id) > (${key.startedAt}::timestamptz, ${key.id}::uuid)
    ) as later`;
  return { query, parse: ([row]) => row.later };
}

export function staleDerivedSessionsRead(tx: Transaction, userId: string, version: number): Read<boolean> {
  const query = tx`
    select exists (
      select 1 from public.sessions
      where user_id = ${userId} and ${staleDerivedSession(tx, version)}
    ) as stale`;
  return { query, parse: ([row]) => row.stale };
}
