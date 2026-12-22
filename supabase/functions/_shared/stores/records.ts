import { type Read, replaceRows } from '../batch.ts';
import { isoTimestamp, type SqlFragment, type Transaction } from '../db.ts';
import {
  type BodyweightRepRecord,
  type CardioRecordKind,
  type CardioRecords,
  emptyRepMaxSlots,
  type RecordState,
  type RepMaxSlot,
} from '../domain/index.ts';

export function repMaxesRead(
  tx: Transaction,
  userId: string,
  exerciseIds: readonly string[],
): Read<RecordState['repMaxes']> {
  return {
    query: tx`
      select exercise_id, reps, load_kg, set_id, achieved_at, exact_set_id
      from public.rep_maxes
      where user_id = ${userId} and exercise_id = any(${exerciseIds as string[]}::uuid[])`,
    parse: (rows) => {
      const repMaxes: Record<string, (RepMaxSlot | null)[]> = {};
      for (const row of rows) {
        const slots = repMaxes[row.exercise_id] ?? emptyRepMaxSlots();
        slots[row.reps - 1] = {
          loadKg: Number(row.load_kg),
          setId: row.set_id,
          achievedAt: isoTimestamp(row.achieved_at),
          exactSetId: row.exact_set_id,
        };
        repMaxes[row.exercise_id] = slots;
      }
      return repMaxes;
    },
  };
}

export function bodyweightRepsRead(
  tx: Transaction,
  userId: string,
  exerciseIds: readonly string[],
): Read<RecordState['bodyweightReps']> {
  return {
    query: tx`
      select exercise_id, max_reps, set_id, achieved_at
      from public.bodyweight_rep_records
      where user_id = ${userId} and exercise_id = any(${exerciseIds as string[]}::uuid[])`,
    parse: (rows) =>
      Object.fromEntries(
        rows.map((row): [string, BodyweightRepRecord] => [
          row.exercise_id,
          { maxReps: row.max_reps, setId: row.set_id, achievedAt: isoTimestamp(row.achieved_at) },
        ]),
      ),
  };
}

export function cardioRecordsRead(
  tx: Transaction,
  userId: string,
  exerciseIds: readonly string[],
): Read<RecordState['cardio']> {
  return {
    query: tx`
      select exercise_id, kind, value, set_id, achieved_at
      from public.cardio_records
      where user_id = ${userId} and exercise_id = any(${exerciseIds as string[]}::uuid[])`,
    parse: (rows) => {
      const cardio: Record<string, Partial<Record<CardioRecordKind, CardioRecords[CardioRecordKind]>>> = {};
      for (const row of rows) {
        cardio[row.exercise_id] = {
          ...cardio[row.exercise_id],
          [row.kind]: { value: Number(row.value), setId: row.set_id, achievedAt: isoTimestamp(row.achieved_at) },
        };
      }
      return cardio;
    },
  };
}

export async function clearRecordCaches(tx: Transaction, userId: string): Promise<void> {
  await tx`delete from public.rep_maxes where user_id = ${userId}`;
  await tx`delete from public.bodyweight_rep_records where user_id = ${userId}`;
  await tx`delete from public.cardio_records where user_id = ${userId}`;
}

export function recordWrites(
  tx: Transaction,
  userId: string,
  exerciseIds: readonly string[],
  records: RecordState,
): SqlFragment[] {
  if (exerciseIds.length === 0) return [];
  const repMaxRows = exerciseIds.flatMap((exerciseId) =>
    (records.repMaxes[exerciseId] ?? []).flatMap((slot, index) =>
      slot === null
        ? []
        : [
            {
              user_id: userId,
              exercise_id: exerciseId,
              reps: index + 1,
              load_kg: slot.loadKg,
              set_id: slot.setId,
              achieved_at: slot.achievedAt,
              exact_set_id: slot.exactSetId,
            },
          ],
    ),
  );

  const bodyweightRows = exerciseIds
    .filter((exerciseId) => records.bodyweightReps[exerciseId])
    .map((exerciseId) => {
      const record = records.bodyweightReps[exerciseId];
      return {
        user_id: userId,
        exercise_id: exerciseId,
        max_reps: record.maxReps,
        set_id: record.setId,
        achieved_at: record.achievedAt,
      };
    });

  const cardioRows = exerciseIds.flatMap((exerciseId) =>
    Object.entries(records.cardio[exerciseId] ?? {}).flatMap(([kind, record]) =>
      record === undefined
        ? []
        : [
            {
              user_id: userId,
              exercise_id: exerciseId,
              kind,
              value: record.value,
              set_id: record.setId,
              achieved_at: record.achievedAt,
            },
          ],
    ),
  );

  const ofExercises = () => tx`user_id = ${userId} and exercise_id = any(${exerciseIds as string[]}::uuid[])`;
  return [
    ...replaceRows(tx, {
      table: 'public.rep_maxes',
      key: ['user_id', 'exercise_id', 'reps'],
      scope: ofExercises(),
      rows: repMaxRows,
    }),
    ...replaceRows(tx, {
      table: 'public.bodyweight_rep_records',
      key: ['user_id', 'exercise_id'],
      scope: ofExercises(),
      rows: bodyweightRows,
    }),
    ...replaceRows(tx, {
      table: 'public.cardio_records',
      key: ['user_id', 'exercise_id', 'kind'],
      scope: ofExercises(),
      rows: cardioRows,
    }),
  ];
}
