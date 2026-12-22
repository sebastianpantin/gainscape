import { readTogether } from '../batch.ts';
import type { Transaction } from '../db.ts';
import {
  type Catalog,
  type ChallengeRun,
  DEFAULT_BALANCE,
  historyOnlySummary,
  pendingSummary,
  planNewSession,
  type SetResult,
  type WritableSession,
} from '../domain/index.ts';
import type { SetPayload } from '../session-payload.ts';
import { assertExercisesKnown, catalogReads, trainedExerciseIds } from './catalog.ts';
import { claimChallengeRun } from './challenges.ts';
import { equippedLoadoutRead } from './gear.ts';
import { skillXpRead } from './history.ts';
import { advanceQuestsForSession } from './quests.ts';
import { deriveNewSession } from './replay.ts';
import {
  assertNoSetIdTaken,
  type InsertedSession,
  insertSession,
  linkedProgramRead,
  type NewSessionRow,
  ownedProgramDayIdRead,
  placeholderSetRow,
  profileSettingsRead,
  type ProgramLink,
  type SessionTiming,
  takenSetIdsRead,
} from './sessions.ts';
import { newSetRow, type PrescriptionSnapshotColumns, prescriptionSnapshotsBySetId } from './set-columns.ts';

interface NewSessionPayload extends SessionTiming {
  id: string;
  notes: string | null;
  programDayId: string | null;
  program: ProgramLink | null;
  challenge: { challengeId: string } | null;
  sets: SetPayload[];
}

interface StoredNewSession {
  stored: InsertedSession;
  programLinked: boolean;
  historyOnly: boolean;
}

type SnapshotsBySetId = ReadonlyMap<string, PrescriptionSnapshotColumns>;

async function storeHistoryOnly(
  tx: Transaction,
  row: NewSessionRow,
  sets: readonly SetResult[],
  snapshots: SnapshotsBySetId,
): Promise<InsertedSession> {
  return await insertSession(
    tx,
    { ...row, historyOnly: true, summary: historyOnlySummary(row.id) },
    sets.map((result) => ({
      ...newSetRow(result, row.id, row.userId),
      ...snapshots.get(result.set.id)!,
    })),
  );
}

async function storeAndReplay(
  tx: Transaction,
  row: NewSessionRow,
  session: WritableSession,
  snapshots: SnapshotsBySetId,
  catalog: Catalog,
  skillXpBeforeSync: Readonly<Record<string, number>>,
): Promise<InsertedSession> {
  const { completedAt } = await insertSession(
    tx,
    row,
    session.sets.map((set) => ({
      ...placeholderSetRow(set, session.id, row.userId, DEFAULT_BALANCE),
      ...snapshots.get(set.id)!,
    })),
  );
  const derived = await deriveNewSession(tx, row.userId, { id: session.id, startedAt: session.startedAt }, catalog);
  const summary = await advanceQuestsForSession(
    tx,
    row.userId,
    {
      endedAt: row.endedAt,
      replayed: derived.replayed,
      catalog: derived.catalog,
      skillXpBeforeSync,
      skillXpAfterSync: derived.skillXp,
    },
    DEFAULT_BALANCE,
  );
  return { summary, completedAt };
}

async function claimedChallenge(
  tx: Transaction,
  userId: string,
  payload: NewSessionPayload,
): Promise<ChallengeRun | null> {
  if (payload.challenge === null) return null;
  const key = { id: payload.id, startedAt: payload.startedAt };
  return await claimChallengeRun(tx, userId, payload.challenge.challengeId, key, DEFAULT_BALANCE);
}

export async function storeNewSession(
  tx: Transaction,
  userId: string,
  payload: NewSessionPayload,
  completedAfter: string | null,
  now: Date,
): Promise<StoredNewSession> {
  const exerciseIds = trainedExerciseIds(payload.sets);
  const [takenSetIds, skills, exercises, profile, programLink, programDayId, gearLoadout, skillXpBeforeSync] =
    await readTogether(tx, [
      takenSetIdsRead(
        tx,
        payload.sets.map((set) => set.id),
      ),
      ...catalogReads(tx, userId, exerciseIds),
      profileSettingsRead(tx, userId),
      linkedProgramRead(tx, userId, payload.program),
      ownedProgramDayIdRead(tx, userId, payload.programDayId),
      equippedLoadoutRead(tx, userId),
      skillXpRead(tx, userId),
    ]);
  assertNoSetIdTaken(takenSetIds);
  const catalog: Catalog = { skills, exercises };
  assertExercisesKnown(catalog, exerciseIds);
  const plan = planNewSession(payload, catalog, profile.bodyweightKg, now.getTime(), DEFAULT_BALANCE);
  const snapshots = prescriptionSnapshotsBySetId(payload.sets, () => programLink !== null);
  const row: NewSessionRow = {
    id: payload.id,
    userId,
    programDayId,
    programLink,
    startedAt: payload.startedAt,
    endedAt: payload.endedAt,
    timezone: profile.timezone,
    historyOnly: false,
    balanceVersion: DEFAULT_BALANCE.version,
    summary: pendingSummary(payload.id),
    notes: payload.notes,
    sessionRpe: payload.sessionRpe,
    gearLoadout,
    challenge: null,
    completedAfter,
  };

  const stored =
    plan.mode === 'scored'
      ? await storeAndReplay(
          tx,
          { ...row, challenge: await claimedChallenge(tx, userId, payload) },
          plan.session,
          snapshots,
          catalog,
          skillXpBeforeSync,
        )
      : await storeHistoryOnly(tx, row, plan.sets, snapshots);
  return { stored, programLinked: programLink !== null, historyOnly: plan.mode === 'history_only' };
}
