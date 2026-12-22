import { type Read, readAlone, readTogether } from '../batch.ts';
import type { DbRow, Transaction } from '../db.ts';
import type { CardioEffortLevel, Catalog, ExerciseDef, ExerciseMeasure, LoadType, SkillDef } from '../domain/index.ts';
import { HttpError } from '../http.ts';

function skillsRead(tx: Transaction): Read<SkillDef[]> {
  return {
    query: tx`select id, key, sort_order, combat_weight from public.skills`,
    parse: (rows) =>
      rows.map((row) => ({
        id: row.id,
        key: row.key,
        sortOrder: row.sort_order,
        combatWeight: Number(row.combat_weight),
      })),
  };
}

interface ExerciseRow {
  id: string;
  modality: string;
  load_type: string | null;
  owner_user_id: string | null;
  reference_pace_s_per_km: number | null;
  pace_unit: string | null;
  max_effort: string | null;
  record_min_distance_m: number | null;
  tracks_distance: boolean;
  measure: string;
  skill_id: string;
  share_bp: number;
}

function exerciseFromRow(row: ExerciseRow): ExerciseDef {
  const base = { id: row.id, builtIn: row.owner_user_id === null, shares: [] };
  if (row.modality !== 'cardio') {
    return { ...base, modality: 'lift', loadType: row.load_type as LoadType, measure: row.measure as ExerciseMeasure };
  }
  return {
    ...base,
    modality: 'cardio',
    cardio: {
      paceUnit: row.pace_unit === 'per_100m' ? 'per_100m' : 'per_km',
      referencePaceSPerKm: row.reference_pace_s_per_km,
      maxEffort: row.max_effort as CardioEffortLevel,
      recordMinDistanceM: row.record_min_distance_m,
      tracksDistance: row.tracks_distance,
    },
  };
}

function exercisesFromRows(rows: readonly DbRow[]): Map<string, ExerciseDef> {
  const exercises = new Map<string, ExerciseDef>();
  for (const row of rows as readonly ExerciseRow[]) {
    const exercise = exercises.get(row.id) ?? exerciseFromRow(row);
    exercise.shares.push({ skillId: row.skill_id, shareBasisPoints: row.share_bp });
    exercises.set(row.id, exercise);
  }
  return exercises;
}

function exercisesVisibleToRead(
  tx: Transaction,
  userId: string,
  exerciseIds: readonly string[],
): Read<Map<string, ExerciseDef>> {
  const query = tx`
    select e.id, e.modality, e.load_type, e.owner_user_id, e.reference_pace_s_per_km, e.pace_unit, e.max_effort,
           e.record_min_distance_m, e.tracks_distance, e.measure, es.skill_id, es.share_bp
    from public.exercises e
    join public.exercise_skills es on es.exercise_id = e.id
    where e.id = any(${exerciseIds as string[]}::uuid[])
      and (e.owner_user_id is null or e.owner_user_id = ${userId})`;
  return { query, parse: exercisesFromRows };
}

export async function loadCatalog(tx: Transaction, userId: string, exerciseIds: readonly string[]): Promise<Catalog> {
  const [skills, exercises] = await readTogether(tx, catalogReads(tx, userId, exerciseIds));
  return { skills, exercises };
}

export function catalogReads(tx: Transaction, userId: string, exerciseIds: readonly string[]) {
  return [skillsRead(tx), exercisesVisibleToRead(tx, userId, exerciseIds)] as const;
}

export async function extendCatalog(
  tx: Transaction,
  userId: string,
  known: Catalog,
  exerciseIds: readonly string[],
): Promise<Catalog> {
  const missing = exerciseIds.filter((id) => !known.exercises.has(id));
  const loaded =
    missing.length === 0
      ? new Map<string, ExerciseDef>()
      : await readAlone(exercisesVisibleToRead(tx, userId, missing));
  const exercises = new Map<string, ExerciseDef>();
  for (const id of exerciseIds) {
    const exercise = known.exercises.get(id) ?? loaded.get(id);
    if (exercise) exercises.set(id, exercise);
  }
  return { skills: known.skills, exercises };
}

export function trainedExerciseIds(sets: readonly { exerciseId: string }[]): string[] {
  return [...new Set(sets.map((set) => set.exerciseId))];
}

export function assertExercisesKnown(catalog: Catalog, exerciseIds: readonly string[]): void {
  const unknownExerciseIds = exerciseIds.filter((id) => !catalog.exercises.has(id));
  if (unknownExerciseIds.length > 0) throw new HttpError(422, 'unknown_exercise', { exerciseIds: unknownExerciseIds });
}
