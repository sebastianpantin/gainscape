import { readAlone, readTogether, replaceRows, writeTogether } from '../batch.ts';
import type { JsonValue, SqlFragment, Transaction } from '../db.ts';
import {
  applyXpGrant,
  type BalanceConfig,
  type Catalog,
  challengeSummary,
  DEFAULT_BALANCE,
  isBefore,
  type RevokedDrop,
  lootCandidates,
  NO_RECORDS,
  priorSkillXp,
  type RecordState,
  recordsFromHistory,
  type ReplayedSession,
  replayHistory,
  revokedInReplayOrder,
  type SessionInput,
  type SessionKey,
  type SessionLootCandidate,
  type SessionSummary,
  type SetResult,
  type SkillXpGrant,
  type StoredSet,
  type StrengthHistoryRow,
} from '../domain/index.ts';
import { HttpError, logUnexpectedError } from '../http.ts';
import { extendCatalog, loadCatalog } from './catalog.ts';
import { syncSessionEvents } from './events.ts';
import { markGarminActivityOfSessionDeleted } from './garmin-activities.ts';
import { revokeDisqualifiedDrops, rollNewSessionLoot } from './loot.ts';
import {
  recordHistoryRead,
  laterSessionsRead,
  priorSkillXpSumsRead,
  replayableSessionsRead,
  skillXpRead,
  staleDerivedSessionsRead,
} from './history.ts';
import { laterQuestGrantsRead, questGrantsFromRead, questXpBeforeRead } from './quests.ts';
import { bodyweightRepsRead, cardioRecordsRead, clearRecordCaches, recordWrites, repMaxesRead } from './records.ts';
import { derivedSetColumns, setSkillXpRows } from './set-columns.ts';
import { markSessionsDerivedAt, sessionExerciseIds, summaryRead, summaryWrites, tombstoneSession } from './sessions.ts';
import {
  clearStrengthCache,
  type NewestSessionStrength,
  newestSessionStrengthWrites,
  refreshedStrengthWrites,
  storesRepsCapacity,
  strengthHistoryRead,
} from './strength.ts';

interface ReplayOutcome {
  replayed: ReplayedSession[];
  catalog: Catalog;
  skillXp: Record<string, number>;
  sessionsReplayed: number;
  setsRewritten: number;
  replayedSessionIds: string[];
  sets: SessionLootCandidate[];
  revokedDrops: RevokedDrop[];
}

interface ReplayScope {
  from: SessionKey | null;
  anchorIsNew: boolean;
  previousExerciseIds: readonly string[];
  deletedSessionIds: readonly string[];
  unchangedSetIds: readonly string[];
  knownCatalog?: Catalog;
}

interface ReplayChanges {
  replayedSessionIds: string[];
  revokedDrops: RevokedDrop[];
}

interface SuffixState {
  suffix: SessionInput[];
  questGrants: SkillXpGrant[];
  isOnlyTheNewAnchor: boolean;
}

interface PriorState {
  strength: StrengthHistoryRow[];
  records: RecordState;
  skillXp: Record<string, number>;
}

async function loadPriorState(
  tx: Transaction,
  userId: string,
  from: SessionKey | null,
  { isOnlyTheNewAnchor }: SuffixState,
  suffixExerciseIds: readonly string[],
  allTouched: readonly string[],
  catalog: Catalog,
  cfg: BalanceConfig,
): Promise<PriorState> {
  if (from === null) return { strength: [], records: NO_RECORDS, skillXp: {} };
  const strengthRead = strengthHistoryRead(tx, userId, suffixExerciseIds, from, cfg);
  if (isOnlyTheNewAnchor) {
    const [strength, repMaxes, bodyweightReps, cardio, skillXp] = await readTogether(tx, [
      strengthRead,
      repMaxesRead(tx, userId, allTouched),
      bodyweightRepsRead(tx, userId, allTouched),
      cardioRecordsRead(tx, userId, allTouched),
      skillXpRead(tx, userId),
    ]);
    return { strength, records: { repMaxes, bodyweightReps, cardio }, skillXp };
  }
  const [strength, recordHistory, priorSums, questXp] = await readTogether(tx, [
    strengthRead,
    recordHistoryRead(tx, userId, allTouched, from),
    priorSkillXpSumsRead(tx, userId, from),
    questXpBeforeRead(tx, userId, from),
  ]);
  return {
    strength,
    records: recordsFromHistory(recordHistory, catalog, cfg),
    skillXp: priorSkillXp(applyXpGrant(priorSums, questXp, cfg), cfg),
  };
}

function newestSessionStrength(
  anchor: ReplayedSession,
  exerciseIds: readonly string[],
  history: readonly StrengthHistoryRow[],
  catalog: Catalog,
): NewestSessionStrength {
  const exercises = exerciseIds.map((exerciseId) => {
    const exercise = catalog.exercises.get(exerciseId);
    const loadType = exercise && exercise.modality !== 'cardio' ? exercise.loadType : null;
    return { exerciseId, usesRepsCapacity: storesRepsCapacity(loadType) };
  });
  const candidates = [...anchor.outputs.sets]
    .sort((a, b) => a.set.position - b.set.position)
    .map((result) => ({
      exerciseId: result.set.exerciseId,
      setId: result.set.id,
      value: result.e1rmCandidateKg ?? result.repsCapacityCandidate ?? null,
    }));
  return { session: anchor.session, exercises, history, candidates };
}

function derivedSetWrites(tx: Transaction, userId: string, results: readonly SetResult[]): SqlFragment[] {
  if (results.length === 0) return [];
  const setIds = results.map((result) => result.set.id);
  const derivedRows = results.map((result) => ({ id: result.set.id, ...derivedSetColumns(result) }));
  return [
    tx`
      update public.sets as target
      set rir = derived.rir,
          rir_source = derived.rir_source,
          rir_flagged = derived.rir_flagged,
          e1rm_before_kg = derived.e1rm_before_kg,
          e1rm_candidate_kg = derived.e1rm_candidate_kg,
          reps_capacity_candidate = derived.reps_capacity_candidate,
          effective_reps = derived.effective_reps,
          xp_awarded = derived.xp_awarded,
          counted_work_s = derived.counted_work_s,
          pace_flagged = derived.pace_flagged,
          updated_at = now()
      from jsonb_to_recordset(${tx.json(derivedRows as unknown as JsonValue)}) as derived (
        id uuid,
        rir numeric(3,1),
        rir_source public.rir_source,
        rir_flagged boolean,
        e1rm_before_kg numeric(6,2),
        e1rm_candidate_kg numeric(6,2),
        reps_capacity_candidate int,
        effective_reps int,
        xp_awarded int,
        counted_work_s int,
        pace_flagged boolean
      )
      where target.id = derived.id
        and (target.rir, target.rir_source, target.rir_flagged, target.e1rm_before_kg, target.e1rm_candidate_kg,
             target.reps_capacity_candidate, target.effective_reps, target.xp_awarded, target.counted_work_s,
             target.pace_flagged)
          is distinct from
            (derived.rir, derived.rir_source, derived.rir_flagged, derived.e1rm_before_kg, derived.e1rm_candidate_kg,
             derived.reps_capacity_candidate, derived.effective_reps, derived.xp_awarded, derived.counted_work_s,
             derived.pace_flagged)`,
    ...replaceRows(tx, {
      table: 'public.set_skill_xp',
      key: ['set_id', 'skill_id'],
      scope: tx`set_id = any(${setIds}::uuid[])`,
      rows: setSkillXpRows(results, userId),
    }),
  ];
}

function skillXpWrites(tx: Transaction, userId: string, skillXp: Readonly<Record<string, number>>): SqlFragment[] {
  return replaceRows(tx, {
    table: 'public.user_skills',
    key: ['user_id', 'skill_id'],
    scope: tx`user_id = ${userId}`,
    rows: Object.entries(skillXp).map(([skillId, xp]) => ({ user_id: userId, skill_id: skillId, xp })),
    touchesUpdatedAt: true,
  });
}

async function replaySessions(
  tx: Transaction,
  userId: string,
  scope: ReplayScope,
  replayStart: SessionKey | null,
  suffixState: SuffixState,
  cfg: BalanceConfig,
): Promise<ReplayOutcome> {
  const { from } = scope;
  const { suffix, questGrants } = suffixState;
  const suffixExerciseIds = [...new Set(suffix.flatMap((session) => session.sets.map((set) => set.exerciseId)))];
  const touched = [...new Set([...suffixExerciseIds, ...scope.previousExerciseIds])];
  const catalog = scope.knownCatalog
    ? await extendCatalog(tx, userId, scope.knownCatalog, touched)
    : await loadCatalog(tx, userId, touched);
  const prior = await loadPriorState(tx, userId, replayStart, suffixState, suffixExerciseIds, touched, catalog, cfg);

  const replay = replayHistory(
    suffix,
    catalog,
    cfg,
    { skillXp: prior.skillXp, bodyweightKg: null, records: prior.records },
    prior.strength,
    questGrants,
  );
  const results = replay.sessions.flatMap((entry) => entry.outputs.sets);

  const summaries = replay.sessions.map((entry) => ({
    id: entry.session.id,
    patch: {
      xpBySkill: entry.outputs.xpBySkill,
      levelUps: entry.outputs.levelUps,
      prs: entry.outputs.prs,
      gearBonusBySkill: entry.outputs.gearBonusBySkill ?? {},
      challenge: challengeSummary(entry.session.challenge, entry.outputs.challengeVerdict),
      challengeBonusBySkill: entry.outputs.challengeBonusBySkill ?? {},
    },
  }));
  await writeTogether(tx, [
    ...derivedSetWrites(tx, userId, results),
    ...skillXpWrites(tx, userId, replay.finalState.skillXp),
    ...recordWrites(tx, userId, touched, replay.finalState.records ?? NO_RECORDS),
    ...summaryWrites(tx, summaries, cfg.version),
    ...(suffixState.isOnlyTheNewAnchor
      ? newestSessionStrengthWrites(
          tx,
          userId,
          newestSessionStrength(replay.sessions[0], touched, prior.strength, catalog),
          cfg,
        )
      : []),
  ]);
  if (!suffixState.isOnlyTheNewAnchor) {
    await writeTogether(tx, await refreshedStrengthWrites(tx, userId, touched, cfg));
  }

  const requestedSuffix = replay.sessions.filter((entry) => from === null || !isBefore(entry.session, from));
  const replayedSessionIds = requestedSuffix.map((entry) => entry.session.id);
  const sets = requestedSuffix.flatMap((entry) =>
    lootCandidates(entry.outputs.sets, catalog).map((candidate) => ({ ...candidate, sessionId: entry.session.id })),
  );
  const isNewAnchor = (sessionId: string) => scope.anchorIsNew && sessionId === from?.id;
  const revoked =
    from === null
      ? []
      : await revokeDisqualifiedDrops(
          tx,
          userId,
          sets,
          replayedSessionIds.filter((sessionId) => !isNewAnchor(sessionId)),
          {
            editedSessionId: from.id,
            deletedSessionIds: scope.deletedSessionIds,
            unchangedSetIds: scope.unchangedSetIds,
          },
          cfg.version,
        );
  await syncSessionEvents(
    tx,
    userId,
    replay.sessions.map((entry) => entry.session.id).filter((sessionId) => !isNewAnchor(sessionId)),
  );

  return {
    replayed: replay.sessions,
    catalog,
    skillXp: replay.finalState.skillXp,
    sessionsReplayed: replay.sessions.length,
    setsRewritten: results.length,
    replayedSessionIds,
    sets,
    revokedDrops: revokedInReplayOrder(revoked, sets, replayedSessionIds),
  };
}

async function rebuildAndReplay(
  tx: Transaction,
  userId: string,
  scope: ReplayScope,
  cfg: BalanceConfig,
): Promise<ReplayOutcome> {
  await clearStrengthCache(tx, userId);
  await clearRecordCaches(tx, userId);
  const suffix = await readAlone(replayableSessionsRead(tx, userId, null, cfg));
  const questGrants = await readAlone(questGrantsFromRead(tx, userId, null));
  const everything = { suffix, questGrants, isOnlyTheNewAnchor: false };
  const outcome = await replaySessions(tx, userId, scope, null, everything, cfg);
  await markSessionsDerivedAt(tx, userId, cfg.version);
  return outcome;
}

async function rebuildAndReplayOrRefuse(
  tx: Transaction,
  userId: string,
  scope: ReplayScope,
  cfg: BalanceConfig,
): Promise<ReplayOutcome> {
  try {
    return await rebuildAndReplay(tx, userId, scope, cfg);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    logUnexpectedError(error);
    throw new HttpError(503, 'rebuild_required');
  }
}

async function replayFrom(
  tx: Transaction,
  userId: string,
  scope: ReplayScope & { from: SessionKey },
  cfg: BalanceConfig,
): Promise<ReplayOutcome> {
  const { from, anchorIsNew } = scope;
  const [hasStaleSessions, suffix, questGrants, hasLaterSessions, hasLaterQuestGrants] = await readTogether(tx, [
    staleDerivedSessionsRead(tx, userId, cfg.version),
    replayableSessionsRead(tx, userId, from, cfg),
    questGrantsFromRead(tx, userId, from),
    laterSessionsRead(tx, userId, from),
    laterQuestGrantsRead(tx, userId, from),
  ]);
  if (hasStaleSessions) return await rebuildAndReplayOrRefuse(tx, userId, scope, cfg);
  const isOnlyTheNewAnchor = anchorIsNew && !hasLaterSessions && !hasLaterQuestGrants;
  return await replaySessions(tx, userId, scope, from, { suffix, questGrants, isOnlyTheNewAnchor }, cfg);
}

const NOTHING_PREVIOUS = { previousExerciseIds: [], deletedSessionIds: [], unchangedSetIds: [] };

interface NewSessionDerivation {
  replayed: ReplayedSession;
  catalog: Catalog;
  skillXp: Record<string, number>;
}

export async function deriveNewSession(
  tx: Transaction,
  userId: string,
  key: SessionKey,
  knownCatalog: Catalog,
): Promise<NewSessionDerivation> {
  const outcome = await replayFrom(
    tx,
    userId,
    { from: key, anchorIsNew: true, ...NOTHING_PREVIOUS, knownCatalog },
    DEFAULT_BALANCE,
  );
  await rollNewSessionLoot(
    tx,
    userId,
    key.id,
    outcome.sets.filter((set) => set.sessionId === key.id),
  );
  return {
    replayed: outcome.replayed.find((entry) => entry.session.id === key.id)!,
    catalog: outcome.catalog,
    skillXp: outcome.skillXp,
  };
}

export async function deriveEditedSession(
  tx: Transaction,
  userId: string,
  key: SessionKey,
  setsBeforeEdit: readonly StoredSet[],
  unchangedSetIds: readonly string[],
): Promise<ReplayChanges & { summary: SessionSummary }> {
  const { replayedSessionIds, revokedDrops } = await replayFrom(
    tx,
    userId,
    {
      from: key,
      anchorIsNew: false,
      previousExerciseIds: [...new Set(setsBeforeEdit.map((set) => set.exerciseId))],
      deletedSessionIds: [],
      unchangedSetIds,
    },
    DEFAULT_BALANCE,
  );
  return { summary: await readAlone(summaryRead(tx, key.id)), replayedSessionIds, revokedDrops };
}

export async function deleteSessionAndRederive(
  tx: Transaction,
  userId: string,
  key: SessionKey,
): Promise<ReplayChanges> {
  const [previousExerciseIds] = await Promise.all([
    sessionExerciseIds(tx, key.id),
    markGarminActivityOfSessionDeleted(tx, userId, key.id),
  ]);
  await tombstoneSession(tx, userId, key);
  const { replayedSessionIds, revokedDrops } = await replayFrom(
    tx,
    userId,
    { from: key, anchorIsNew: false, previousExerciseIds, deletedSessionIds: [key.id], unchangedSetIds: [] },
    DEFAULT_BALANCE,
  );
  return { replayedSessionIds, revokedDrops };
}

export async function rebuildDerivedState(tx: Transaction, userId: string) {
  const { sessionsReplayed, setsRewritten } = await rebuildAndReplay(
    tx,
    userId,
    { from: null, anchorIsNew: false, ...NOTHING_PREVIOUS },
    DEFAULT_BALANCE,
  );
  return { sessionsReplayed, setsRewritten };
}
