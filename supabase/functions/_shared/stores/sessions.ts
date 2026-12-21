import { insertRows, type Read, writeTogether } from '../batch.ts';
import { type DbRow, isoTimestamp, type JsonValue, nullableNumber, type SqlFragment, type Transaction } from '../db.ts';
import {
  type BalanceConfig,
  type ChallengeRun,
  decodeStoredSet,
  type ChallengeSummary,
  type GearLoadout,
  isSessionEditable,
  type SessionKey,
  type SessionSummary,
  setKind,
  type StoredSet,
  STORED_SET_COLUMNS,
  type StoredSetColumnRow,
  storedSetColumnsOf,
  type WritableSet,
} from '../domain/index.ts';
import { HttpError } from '../http.ts';
import { inputColumnsWithEffort, type PrescriptionSnapshotColumns } from './set-columns.ts';

export interface SessionTiming {
  startedAt: string;
  endedAt: string;
  sessionRpe: number | null;
}

export interface StoredSession extends SessionTiming {
  userId: string;
  summary: SessionSummary;
  completedAt: string;
  programLinked: boolean;
  notes: string | null;
}

export interface ProgramLink {
  enrollmentId: string;
  position: Record<string, unknown>;
}

export interface InsertedSession {
  summary: SessionSummary;
  completedAt: string;
}

interface ProfileSettings {
  bodyweightKg: number | null;
  timezone: string;
}

export interface NewSessionRow extends SessionTiming {
  id: string;
  userId: string;
  programDayId: string | null;
  programLink: ProgramLink | null;
  timezone: string;
  historyOnly: boolean;
  balanceVersion: number;
  summary: Partial<SessionSummary>;
  notes: string | null;
  gearLoadout: GearLoadout;
  challenge: ChallengeRun | null;
  completedAfter?: string | null;
}

export async function lockUser(
  tx: Transaction,
  userId: string,
  missingProfile = new HttpError(403, 'profile_missing'),
): Promise<void> {
  const [profile] = await tx`select id from public.profiles where id = ${userId} for update`;
  if (!profile) throw missingProfile;
}

export function sessionRead(tx: Transaction, sessionId: string): Read<StoredSession | null> {
  const query = tx`
    select user_id, summary, completed_at, enrollment_id, started_at, ended_at, session_rpe, notes
    from public.sessions
    where id = ${sessionId}`;
  return { query, parse: ([row]) => (row === undefined ? null : storedSession(row)) };
}

function storedSession(row: DbRow): StoredSession {
  return {
    userId: row.user_id,
    summary: row.summary,
    completedAt: isoTimestamp(row.completed_at),
    programLinked: row.enrollment_id !== null,
    startedAt: isoTimestamp(row.started_at),
    endedAt: isoTimestamp(row.ended_at),
    sessionRpe: row.session_rpe,
    notes: row.notes,
  };
}

interface OwnedSession {
  key: SessionKey;
  historyOnly: boolean;
  revision: number;
  notes: string | null;
  summary: SessionSummary;
  programLinked: boolean;
}

export function requiredOwnedSessionRead(tx: Transaction, userId: string, sessionId: string): Read<OwnedSession> {
  return {
    query: tx`
      select user_id, started_at, history_only, revision, notes, summary, enrollment_id
      from public.sessions where id = ${sessionId}`,
    parse: ([row]) => {
      if (row === undefined || row.user_id !== userId) throw new HttpError(404, 'session_not_found');
      return ownedSession(sessionId, row);
    },
  };
}

function ownedSession(sessionId: string, row: DbRow): OwnedSession {
  return {
    key: { id: sessionId, startedAt: isoTimestamp(row.started_at) },
    historyOnly: row.history_only,
    revision: row.revision,
    notes: row.notes,
    summary: row.summary,
    programLinked: row.enrollment_id !== null,
  };
}

function isOwnedSessionEditable(session: OwnedSession, now: number): boolean {
  return isSessionEditable({ historyOnly: session.historyOnly, startedAt: session.key.startedAt }, now);
}

export function assertEditableAt(session: OwnedSession, ifRevision: number | undefined, now: number): void {
  if (!isOwnedSessionEditable(session, now)) throw new HttpError(409, 'edit_window_closed');
  if (ifRevision !== undefined && ifRevision !== session.revision) {
    throw new HttpError(409, 'revision_conflict', { revision: session.revision });
  }
}

interface StoredSets {
  storedSets: StoredSet[];
  storedById: Map<string, StoredSet>;
}

export function storedSetsRead(tx: Transaction, sessionId: string): Read<StoredSets> {
  return {
    query: tx`
      select ${tx([...STORED_SET_COLUMNS])} from public.sets where session_id = ${sessionId} order by position`,
    parse: (rows) => {
      const storedSets = rows.map((row) => decodeStoredSet(storedSetColumnsOf(row as StoredSetColumnRow)));
      return { storedSets, storedById: new Map(storedSets.map((set) => [set.id, set])) };
    },
  };
}

export function tombstoneOwnerRead(tx: Transaction, sessionId: string): Read<string | null> {
  return {
    query: tx`select user_id from public.deleted_sessions where id = ${sessionId}`,
    parse: ([row]) => row?.user_id ?? null,
  };
}

export function takenSetIdsRead(tx: Transaction, setIds: readonly string[]): Read<string[]> {
  return {
    query: tx`select id from public.sets where id = any(${setIds as string[]}::uuid[])`,
    parse: (rows) => rows.map((row) => row.id),
  };
}

export function assertNoSetIdTaken(takenSetIds: readonly string[]): void {
  if (takenSetIds.length > 0) throw new HttpError(409, 'set_id_conflict', { setIds: takenSetIds });
}

export function profileSettingsRead(tx: Transaction, userId: string): Read<ProfileSettings> {
  return {
    query: tx`select bodyweight_kg, timezone from public.profile_private where user_id = ${userId}`,
    parse: ([privateProfile]) => ({
      bodyweightKg: nullableNumber(privateProfile?.bodyweight_kg),
      timezone: privateProfile?.timezone ?? 'UTC',
    }),
  };
}

export function ownedProgramDayIdRead(
  tx: Transaction,
  userId: string,
  programDayId: string | null,
): Read<string | null> {
  return {
    query: tx`
      select d.id from public.program_days d join public.programs p on p.id = d.program_id
      where d.id = ${programDayId}::uuid and p.owner_user_id = ${userId}`,
    parse: ([row]) => row?.id ?? null,
  };
}

export function linkedProgramRead(
  tx: Transaction,
  userId: string,
  program: ProgramLink | null,
): Read<ProgramLink | null> {
  const query = tx`
    select e.id from public.program_enrollments e
    join public.program_templates t on t.key = e.template_key and t.version = e.template_version
    where e.id = ${program?.enrollmentId ?? null}::uuid and e.user_id = ${userId}
      and private.is_valid_program_position(t.definition -> 'schedule', ${tx.json((program?.position ?? null) as JsonValue)})`;
  return { query, parse: ([row]) => (row === undefined ? null : program) };
}

export function prescriptionRefsRead(tx: Transaction, sessionId: string): Read<Map<string, string>> {
  return {
    query: tx`
      select id, prescription_ref from public.sets where session_id = ${sessionId} and prescription_ref is not null`,
    parse: (rows) => new Map(rows.map((row) => [row.id, row.prescription_ref])),
  };
}

export function placeholderSetRow(set: WritableSet, sessionId: string, userId: string, cfg: BalanceConfig) {
  const kind = setKind(set);
  return {
    ...inputColumnsWithEffort(set, cfg),
    session_id: sessionId,
    user_id: userId,
    rir: null,
    rir_source: kind === 'cardio' ? 'default' : 'cold_start',
    rir_flagged: false,
    e1rm_before_kg: null,
    e1rm_candidate_kg: null,
    reps_capacity_candidate: null,
    effective_reps: 0,
    xp_awarded: 0,
    pace_flagged: false,
  };
}

export async function writeEditedSession(
  tx: Transaction,
  userId: string,
  sessionId: string,
  notes: string | null,
  storedSets: readonly StoredSet[],
  requested: readonly WritableSet[],
  addedSnapshots: ReadonlyMap<string, PrescriptionSnapshotColumns>,
  cfg: BalanceConfig,
): Promise<void> {
  const requestedIds = new Set(requested.map((set) => set.id));
  const storedIds = new Set(storedSets.map((set) => set.id));
  const removedIds = storedSets.filter((set) => !requestedIds.has(set.id)).map((set) => set.id);
  const kept = requested.filter((set) => storedIds.has(set.id));
  const added = requested.filter((set) => !storedIds.has(set.id));

  await tx`set constraints public.sets_session_id_position_key deferred`;
  if (removedIds.length > 0) {
    await tx`delete from public.sets where session_id = ${sessionId} and id = any(${removedIds}::uuid[])`;
  }
  const writes = [
    tx`
      update public.sessions
      set notes = ${notes}, revision = revision + 1, updated_at = now()
      where id = ${sessionId}`,
  ];
  if (kept.length > 0) {
    const rows = kept.map((set) => inputColumnsWithEffort(set, cfg));
    writes.push(tx`
      update public.sets as target
      set exercise_id = derived.exercise_id,
          position = derived.position,
          weight_kg = derived.weight_kg,
          effective_load_kg = derived.effective_load_kg,
          reps = derived.reps,
          is_warmup = derived.is_warmup,
          effort_input_type = derived.effort_input_type,
          effort_value = derived.effort_value,
          pain = derived.pain,
          duration_s = derived.duration_s,
          distance_m = derived.distance_m,
          interval_work_s = derived.interval_work_s,
          interval_rest_s = derived.interval_rest_s,
          interval_rounds = derived.interval_rounds,
          counted_work_s = derived.counted_work_s,
          updated_at = now()
      from jsonb_to_recordset(${tx.json(rows as unknown as JsonValue)}) as derived (
        id uuid,
        exercise_id uuid,
        position int,
        weight_kg numeric,
        effective_load_kg numeric,
        reps int,
        is_warmup boolean,
        effort_input_type public.effort_input_type,
        effort_value numeric,
        pain int,
        duration_s int,
        distance_m numeric,
        interval_work_s int,
        interval_rest_s int,
        interval_rounds int,
        counted_work_s int
      )
      where target.id = derived.id and target.session_id = ${sessionId}`);
  }
  if (added.length > 0) {
    const rows = added.map((set) => ({
      ...placeholderSetRow(set, sessionId, userId, cfg),
      ...addedSnapshots.get(set.id)!,
    }));
    writes.push(insertRows(tx, 'public.sets', rows));
  }
  await writeTogether(tx, writes);
}

export async function sessionExerciseIds(tx: Transaction, sessionId: string): Promise<string[]> {
  const rows = await tx`select distinct exercise_id from public.sets where session_id = ${sessionId}`;
  return rows.map((row) => row.exercise_id);
}

export async function tombstoneSession(tx: Transaction, userId: string, key: SessionKey): Promise<void> {
  await tx`
    insert into public.deleted_sessions (id, user_id, started_at)
    values (${key.id}, ${userId}, ${key.startedAt})`;
  await tx`delete from public.sessions where id = ${key.id} and user_id = ${userId}`;
}

export function setsOfSession(tx: Transaction): SqlFragment {
  return tx`(select * from public.sets where session_id = s.id offset 0)`;
}

export function staleDerivedSession(tx: Transaction, version: number) {
  return tx`not history_only and derived_balance_version <> ${version}`;
}

export async function markSessionsDerivedAt(tx: Transaction, userId: string, version: number): Promise<void> {
  await tx`
    update public.sessions set derived_balance_version = ${version}
    where user_id = ${userId} and ${staleDerivedSession(tx, version)}`;
}

export async function insertSession(
  tx: Transaction,
  row: NewSessionRow,
  setRows: readonly Record<string, unknown>[],
): Promise<InsertedSession> {
  if (setRows.length === 0) throw new Error(`session ${row.id} has no sets`);
  const programPosition = row.programLink === null ? null : tx.json(row.programLink.position as JsonValue);
  const [inserted] = await tx`
    with inserted_sets as (${insertRows(tx, 'public.sets', setRows)})
    insert into public.sessions
      (id, user_id, program_day_id, enrollment_id, program_position, started_at, ended_at, local_date, timezone,
       history_only, balance_version, derived_balance_version, summary, notes, session_rpe, gear_loadout, challenge,
       completed_at)
    values
      (${row.id}, ${row.userId}, ${row.programDayId}, ${row.programLink?.enrollmentId ?? null}, ${programPosition},
       ${row.startedAt}, ${row.endedAt}, (${row.startedAt}::timestamptz at time zone ${row.timezone})::date,
       ${row.timezone}, ${row.historyOnly}, ${row.balanceVersion}, ${row.balanceVersion},
       ${tx.json(row.summary as unknown as JsonValue)}, ${row.notes}, ${row.sessionRpe},
       ${tx.json(row.gearLoadout as JsonValue)},
       ${row.challenge === null ? null : tx.json(row.challenge as unknown as JsonValue)},
       greatest(date_trunc('milliseconds', now()),
                ${row.completedAfter ?? null}::timestamptz + interval '1 millisecond'))
    returning summary, completed_at`;
  return { summary: inserted.summary, completedAt: isoTimestamp(inserted.completed_at) };
}

export function summaryRead(tx: Transaction, sessionId: string): Read<SessionSummary> {
  return {
    query: tx`select summary from public.sessions where id = ${sessionId}`,
    parse: ([row]) => row.summary,
  };
}

interface SummaryPatch {
  id: string;
  patch: Pick<SessionSummary, 'xpBySkill' | 'levelUps' | 'prs'> & {
    gearBonusBySkill: Record<string, number>;
    challenge: ChallengeSummary | null;
    challengeBonusBySkill: Record<string, number>;
  };
}

export function summaryWrites(
  tx: Transaction,
  entries: readonly SummaryPatch[],
  derivedBalanceVersion: number,
): SqlFragment[] {
  if (entries.length === 0) return [];
  const write = tx`
    update public.sessions as target
    set summary = target.summary || derived.patch,
        derived_balance_version = ${derivedBalanceVersion},
        updated_at = now()
    from jsonb_to_recordset(${tx.json(entries as unknown as JsonValue)}) as derived (id uuid, patch jsonb)
    where target.id = derived.id
      and (target.summary, target.derived_balance_version)
          is distinct from (target.summary || derived.patch, ${derivedBalanceVersion}::int)`;
  return [write];
}
