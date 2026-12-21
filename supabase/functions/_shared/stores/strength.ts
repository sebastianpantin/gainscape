import { type Read, readAlone, readTogether, replaceRows } from '../batch.ts';
import { type DbRow, isoTimestamp, nullableNumber, type SqlFragment, type Transaction } from '../db.ts';
import {
  type BalanceConfig,
  currentStrength,
  type LoadType,
  measuresRepsCapacity,
  MS_PER_DAY,
  type SessionKey,
  type StrengthCandidate,
  type StrengthHistoryRow,
  strengthStateAt,
} from '../domain/index.ts';

function strengthHistoryRow(row: DbRow): StrengthHistoryRow {
  return {
    exerciseId: row.exercise_id,
    session: { id: row.session_id, startedAt: isoTimestamp(row.started_at) },
    isWarmup: row.is_warmup,
    strengthCandidate: nullableNumber(row.candidate),
  };
}

export function strengthHistoryRead(
  tx: Transaction,
  userId: string,
  exerciseIds: readonly string[],
  before: SessionKey,
  cfg: BalanceConfig,
): Read<StrengthHistoryRow[]> {
  const windowStart = new Date(Date.parse(before.startedAt) - cfg.e1rmWindowDays * MS_PER_DAY).toISOString();
  const query = tx`
    with prior as (
      select st.exercise_id, s.id as session_id, s.started_at, st.is_warmup,
             coalesce(st.e1rm_candidate_kg, st.reps_capacity_candidate) as candidate
      from public.sets st
      join public.sessions s on s.id = st.session_id
      where s.user_id = ${userId}
        and st.user_id = ${userId}
        and not s.history_only
        and st.reps is not null
        and st.exercise_id = any(${exerciseIds as string[]}::uuid[])
        and (s.started_at, s.id) < (${before.startedAt}::timestamptz, ${before.id}::uuid)
    ),
    latest_session_with_candidates as (
      select distinct on (exercise_id) exercise_id, started_at
      from prior
      where candidate is not null
      order by exercise_id, started_at desc, session_id desc
    ),
    first_working_set as (
      select distinct on (exercise_id) exercise_id, session_id, started_at
      from prior
      where not is_warmup
      order by exercise_id, started_at, session_id
    )
    select prior.exercise_id, prior.session_id, prior.started_at, prior.is_warmup, prior.candidate
    from prior
    left join latest_session_with_candidates latest on latest.exercise_id = prior.exercise_id
    where prior.started_at >= ${windowStart}::timestamptz or prior.started_at >= latest.started_at
    union all
    select exercise_id, session_id, started_at, false, null
    from first_working_set`;

  return { query, parse: (rows) => rows.map(strengthHistoryRow) };
}

export function storesRepsCapacity(loadType: LoadType | null): boolean {
  return loadType !== null && measuresRepsCapacity(loadType);
}

interface LatestSessionForExercise {
  exerciseId: string;
  usesRepsCapacity: boolean;
  session: SessionKey;
}

function latestSessionPerExerciseRead(
  tx: Transaction,
  userId: string,
  exerciseIds: readonly string[],
): Read<LatestSessionForExercise[]> {
  const query = tx`
    select distinct on (st.exercise_id) st.exercise_id, e.load_type, s.id as session_id, s.started_at
    from public.sets st
    join public.sessions s on s.id = st.session_id
    join public.exercises e on e.id = st.exercise_id
    where s.user_id = ${userId}
      and st.user_id = ${userId}
      and not s.history_only
      and st.exercise_id = any(${exerciseIds as string[]}::uuid[])
    order by st.exercise_id, s.started_at desc, s.id desc`;
  return {
    query,
    parse: (rows) =>
      rows.map((row) => ({
        exerciseId: row.exercise_id,
        usesRepsCapacity: storesRepsCapacity(row.load_type),
        session: { id: row.session_id, startedAt: isoTimestamp(row.started_at) },
      })),
  };
}

type SessionCandidate = StrengthCandidate & { sessionId: string };

function storedCandidatesRead(tx: Transaction, latest: readonly LatestSessionForExercise[]): Read<SessionCandidate[]> {
  const query = tx`
    select st.session_id, st.exercise_id, st.id, coalesce(st.e1rm_candidate_kg, st.reps_capacity_candidate) as candidate
    from public.sets st
    join unnest(
      ${latest.map((entry) => entry.session.id)}::uuid[],
      ${latest.map((entry) => entry.exerciseId)}::uuid[]
    ) as latest (session_id, exercise_id) on latest.session_id = st.session_id and latest.exercise_id = st.exercise_id
    order by st.session_id, st.position`;
  return {
    query,
    parse: (rows) =>
      rows.map((row) => ({
        sessionId: row.session_id,
        exerciseId: row.exercise_id,
        setId: row.id,
        value: nullableNumber(row.candidate),
      })),
  };
}

function exerciseMaxRows(
  userId: string,
  group: readonly LatestSessionForExercise[],
  history: readonly StrengthHistoryRow[],
  candidates: readonly StrengthCandidate[],
  cfg: BalanceConfig,
) {
  const strength = currentStrength(strengthStateAt(history, group[0].session, cfg), candidates);
  return group.flatMap((entry) => {
    const current = strength[entry.exerciseId];
    if (!current) return [];
    return [
      {
        user_id: userId,
        exercise_id: entry.exerciseId,
        e1rm_kg: entry.usesRepsCapacity ? null : current.value,
        reps_capacity: entry.usesRepsCapacity ? current.value : null,
        source_set_id: current.sourceSetId,
      },
    ];
  });
}

function exerciseMaxWrites(
  tx: Transaction,
  userId: string,
  exerciseIds: readonly string[],
  rows: readonly Record<string, unknown>[],
): SqlFragment[] {
  return replaceRows(tx, {
    table: 'public.exercise_maxes',
    key: ['user_id', 'exercise_id'],
    scope: tx`user_id = ${userId} and exercise_id = any(${exerciseIds as string[]}::uuid[])`,
    rows,
    touchesUpdatedAt: true,
  });
}

export async function clearStrengthCache(tx: Transaction, userId: string): Promise<void> {
  await tx`delete from public.exercise_maxes where user_id = ${userId}`;
}

export interface NewestSessionStrength {
  session: SessionKey;
  exercises: readonly { exerciseId: string; usesRepsCapacity: boolean }[];
  history: readonly StrengthHistoryRow[];
  candidates: readonly StrengthCandidate[];
}

export function newestSessionStrengthWrites(
  tx: Transaction,
  userId: string,
  newest: NewestSessionStrength,
  cfg: BalanceConfig,
): SqlFragment[] {
  if (newest.exercises.length === 0) return [];
  const group = newest.exercises.map((exercise) => ({ ...exercise, session: newest.session }));
  return exerciseMaxWrites(
    tx,
    userId,
    group.map((entry) => entry.exerciseId),
    exerciseMaxRows(userId, group, newest.history, newest.candidates, cfg),
  );
}

export async function refreshedStrengthWrites(
  tx: Transaction,
  userId: string,
  exerciseIds: readonly string[],
  cfg: BalanceConfig,
): Promise<SqlFragment[]> {
  if (exerciseIds.length === 0) return [];
  const latest = await readAlone(latestSessionPerExerciseRead(tx, userId, exerciseIds));
  const groups = [...Map.groupBy(latest, (entry) => entry.session.id).values()];
  const [candidates, ...histories] = await readTogether(tx, [
    storedCandidatesRead(tx, latest),
    ...groups.map((group) =>
      strengthHistoryRead(
        tx,
        userId,
        group.map((entry) => entry.exerciseId),
        group[0].session,
        cfg,
      ),
    ),
  ]);
  const candidatesBySession = Map.groupBy(candidates, (candidate) => candidate.sessionId);
  const rows = groups.flatMap((group, index) =>
    exerciseMaxRows(userId, group, histories[index], candidatesBySession.get(group[0].session.id) ?? [], cfg),
  );
  return exerciseMaxWrites(tx, userId, exerciseIds, rows);
}
