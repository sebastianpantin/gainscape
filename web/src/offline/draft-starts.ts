import {
  type ChallengeDefinition,
  e1rmAtSessionStart,
  loadTargetKg,
  type Position,
  type PrescribedExercise,
  type RoundingSetting,
  type StrengthState,
  type WeightUnit,
} from '@domain/index.ts';
import type { CardioActivity, HoldMeasure, LoadType } from '../lib/exercises/catalog-rules.ts';
import { type CatalogChallenge, challengeLoadKg } from '../lib/collection/challenge-rules.ts';
import {
  type BoutSet,
  defaultWeightKg,
  type HoldSet,
  type LiftSet,
  STARTING_REPS,
  withLoadType,
} from '../lib/workout/exercise-edit-rules.ts';
import { type LastLoggedSet } from './draft-edits.ts';
import {
  type DraftExercise,
  type DraftProgram,
  type HoldDraftExercise,
  type LiftDraftExercise,
  withValidSupersets,
  type WorkoutDraft,
} from './draft-format.ts';

const CHALLENGE_REPS_PER_SET = 10;

export function startDraft(): WorkoutDraft {
  return {
    sessionId: crypto.randomUUID(),
    startedAt: new Date().toISOString(),
    finishedAt: null,
    programDayId: null,
    programLabel: null,
    program: null,
    challenge: null,
    exercises: [],
  };
}

export type PlannedProgression =
  { kind: 'none' } | { kind: 'fixed' } | { kind: 'linear'; incrementKg: number; incrementLb: number };

export type ProgressionKind = PlannedProgression['kind'];

export interface PlannedExercise {
  exerciseId: string;
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
  targetDurationS?: number | null;
  progression: PlannedProgression;
}

interface StartableDay {
  id: string;
  name: string;
  programName: string;
  exercises: PlannedExercise[];
}

export type CatalogEntry = { name: string; archived: boolean } & (
  { modality?: 'lift'; loadType: LoadType; equipment?: string; measure?: HoldMeasure } | { modality: 'cardio' }
);

export const LABEL_SEPARATOR = ' — ';

export function programLabelFor(programName: string, dayName: string): string {
  return `${programName}${LABEL_SEPARATOR}${dayName}`;
}

export function draftProgramOf(day: PrescribedDayStart): DraftProgram {
  return { enrollmentId: day.enrollmentId, position: day.position, templateKey: day.templateKey };
}

function draftNameOf(exercise: { name: string; archived: boolean }): string {
  return exercise.archived ? `${exercise.name} (archived)` : exercise.name;
}

type LiftCatalogEntry = Extract<CatalogEntry, { loadType: LoadType }>;

function liftDraftExercises<Entry extends { exerciseId: string }>(
  entries: readonly Entry[],
  exercisesById: ReadonlyMap<string, CatalogEntry>,
  targetAndSets: (
    entry: Entry,
    exercise: LiftCatalogEntry,
  ) => Pick<LiftDraftExercise, 'target' | 'sets' | 'supersetId'>,
): { exercises: DraftExercise[]; skippedExerciseIds: string[] } {
  const skippedExerciseIds: string[] = [];
  const exercises = entries.flatMap((entry): DraftExercise[] => {
    const exercise = exercisesById.get(entry.exerciseId);
    if (!exercise || exercise.modality === 'cardio') {
      skippedExerciseIds.push(entry.exerciseId);
      return [];
    }
    return [
      {
        clientId: crypto.randomUUID(),
        exerciseId: entry.exerciseId,
        name: draftNameOf(exercise),
        modality: 'lift',
        loadType: exercise.loadType,
        ...targetAndSets(entry, exercise),
      },
    ];
  });
  return { exercises, skippedExerciseIds };
}

function startingWeightKg(loadType: LoadType, last: LastLoggedSet | undefined): number {
  return loadType === 'bodyweight' ? 0 : (last?.weightKg ?? defaultWeightKg(loadType));
}

function timedHoldExercise(
  planned: PlannedExercise,
  durationS: number,
  exercise: CatalogEntry | undefined,
  last: LastLoggedSet | undefined,
): HoldDraftExercise | null {
  if (exercise === undefined || exercise.modality === 'cardio' || exercise.measure !== 'time') return null;
  const weightKg = startingWeightKg(exercise.loadType, last);
  return {
    clientId: crypto.randomUUID(),
    exerciseId: planned.exerciseId,
    name: draftNameOf(exercise),
    modality: 'hold',
    measure: 'time',
    loadType: exercise.loadType,
    sets: Array.from({ length: planned.targetSets }, () => ({
      id: crypto.randomUUID(),
      kind: 'hold' as const,
      weightKg,
      durationS,
      distanceM: null,
      effort: null,
      done: false,
    })),
  };
}

export function startDraftFromDay(
  day: StartableDay,
  exercisesById: ReadonlyMap<string, CatalogEntry>,
  lastSets: ReadonlyMap<string, LastLoggedSet>,
  now: Date,
): { draft: WorkoutDraft; skippedExerciseIds: string[] } {
  const skippedExerciseIds: string[] = [];
  const exercises = day.exercises.flatMap((planned): DraftExercise[] => {
    const last = lastSets.get(planned.exerciseId);
    if (planned.targetDurationS != null) {
      const hold = timedHoldExercise(planned, planned.targetDurationS, exercisesById.get(planned.exerciseId), last);
      if (hold === null) skippedExerciseIds.push(planned.exerciseId);
      return hold === null ? [] : [hold];
    }
    const started = liftDraftExercises([planned], exercisesById, (_, exercise) => {
      const weightKg = startingWeightKg(exercise.loadType, last);
      return {
        target: { sets: planned.targetSets, repsMin: planned.targetRepsMin, repsMax: planned.targetRepsMax },
        sets: Array.from({ length: planned.targetSets }, () => ({
          id: crypto.randomUUID(),
          weightKg,
          reps: planned.targetRepsMin,
          effort: null,
          done: false,
          isWarmup: false,
        })),
      };
    });
    skippedExerciseIds.push(...started.skippedExerciseIds);
    return started.exercises;
  });
  return {
    draft: {
      sessionId: crypto.randomUUID(),
      startedAt: now.toISOString(),
      finishedAt: null,
      programDayId: day.id,
      programLabel: programLabelFor(day.programName, day.name),
      program: null,
      challenge: null,
      exercises,
    },
    skippedExerciseIds,
  };
}

export interface PrescribedDayStart {
  enrollmentId: string;
  templateKey: string;
  programName: string;
  dayName: string;
  position: Position;
  exercises: readonly PrescribedExercise[];
}

export function prescribedDayExercises(
  day: PrescribedDayStart,
  exercisesById: ReadonlyMap<string, CatalogEntry>,
): { exercises: DraftExercise[]; skippedExerciseIds: string[] } {
  return liftDraftExercises(day.exercises, exercisesById, (prescribed, exercise) => ({
    target: null,
    sets: prescribed.sets.map((set) => ({
      id: crypto.randomUUID(),
      weightKg: set.weightKg ?? set.suggestedWeightKg ?? defaultWeightKg(exercise.loadType),
      reps: set.reps ?? STARTING_REPS,
      effort: null,
      done: false,
      isWarmup: false,
      prescription: set.snapshot,
      prescriptionDetail: { pct: set.pct, optional: set.optional },
    })),
  }));
}

export function startDraftFromPrescription(
  day: PrescribedDayStart,
  exercisesById: ReadonlyMap<string, CatalogEntry>,
  now: Date,
): { draft: WorkoutDraft; skippedExerciseIds: string[] } {
  const { exercises, skippedExerciseIds } = prescribedDayExercises(day, exercisesById);
  return {
    draft: {
      sessionId: crypto.randomUUID(),
      startedAt: now.toISOString(),
      finishedAt: null,
      programDayId: null,
      programLabel: programLabelFor(day.programName, day.dayName),
      program: draftProgramOf(day),
      challenge: null,
      exercises,
    },
    skippedExerciseIds,
  };
}

interface PlannedChallengeExercise {
  exerciseId: string;
  sets: number;
  reps: number;
  pct: number | null;
  supersetId: string | null;
}

function plannedChallengeExercises(definition: ChallengeDefinition): PlannedChallengeExercise[] {
  if (definition.kind === 'prescription') {
    return definition.groups.flatMap((group) => {
      const supersetId = group.exercises.length > 1 ? crypto.randomUUID() : null;
      return group.exercises.map(({ exerciseId, reps, pct }) => ({
        exerciseId,
        sets: group.rounds,
        reps,
        pct,
        supersetId,
      }));
    });
  }
  if (definition.metric !== 'reps' || definition.exerciseId === null) return [];
  return [
    {
      exerciseId: definition.exerciseId,
      sets: Math.ceil(definition.target / CHALLENGE_REPS_PER_SET),
      reps: CHALLENGE_REPS_PER_SET,
      pct: definition.minPct,
      supersetId: null,
    },
  ];
}

export function startDraftFromChallenge(
  challenge: CatalogChallenge,
  exercisesById: ReadonlyMap<string, CatalogEntry>,
  strength: StrengthState,
  rounding: RoundingSetting,
  unit: WeightUnit,
  now: Date,
): { draft: WorkoutDraft; skippedExerciseIds: string[] } {
  const targetLoadsKg: Record<string, number | null> = {};
  const { exercises, skippedExerciseIds } = liftDraftExercises(
    plannedChallengeExercises(challenge.definition),
    exercisesById,
    (planned, exercise) => {
      const target =
        planned.pct === null ? null : loadTargetKg(planned.pct, e1rmAtSessionStart(strength, planned.exerciseId));
      const weightKg =
        target === null || exercise.loadType !== 'external'
          ? defaultWeightKg(exercise.loadType)
          : challengeLoadKg(target, rounding, unit, (exercise.equipment ?? 'barbell') === 'barbell');
      targetLoadsKg[planned.exerciseId] = planned.pct === null ? null : weightKg;
      return {
        target: null,
        supersetId: planned.supersetId,
        sets: Array.from({ length: planned.sets }, () => ({
          id: crypto.randomUUID(),
          weightKg,
          reps: planned.reps,
          effort: null,
          done: false,
          isWarmup: false,
        })),
      };
    },
  );
  return {
    draft: {
      sessionId: crypto.randomUUID(),
      startedAt: now.toISOString(),
      finishedAt: null,
      programDayId: null,
      programLabel: `Challenge — ${challenge.name}`,
      program: null,
      challenge: { challengeId: challenge.id, name: challenge.name, definition: challenge.definition, targetLoadsKg },
      exercises: withValidSupersets(exercises),
    },
    skippedExerciseIds,
  };
}

export type PastExercise = { exerciseId: string } & (
  | { modality: 'lift'; sets: readonly LiftSet[] }
  | { modality: 'hold'; measure: HoldMeasure; sets: readonly HoldSet[] }
  | { modality: 'cardio'; sets: readonly BoutSet[] }
);

export type RepeatableExercise = { name: string; archived: boolean } & (
  { modality: 'lift'; loadType: LoadType; measure?: HoldMeasure } | { modality: 'cardio'; activity: CardioActivity }
);

function repeatedExercise(past: PastExercise, exercise: RepeatableExercise | undefined): DraftExercise | null {
  if (exercise === undefined) return null;
  const identity = { clientId: crypto.randomUUID(), exerciseId: past.exerciseId, name: draftNameOf(exercise) };
  if (past.modality === 'cardio') {
    if (exercise.modality !== 'cardio') return null;
    const { activity } = exercise;
    return {
      ...identity,
      modality: 'cardio',
      activity,
      sets: past.sets.map(({ durationS, distanceM, interval }) => ({
        id: crypto.randomUUID(),
        kind: 'cardio',
        durationS,
        distanceM: activity.tracksDistance ? distanceM : null,
        interval,
        effort: null,
        done: false,
      })),
    };
  }
  if (exercise.modality === 'cardio') return null;
  const { loadType, measure } = exercise;
  if (past.modality === 'hold') {
    if (measure !== past.measure) return null;
    const hold: HoldDraftExercise = {
      ...identity,
      modality: 'hold',
      measure,
      loadType,
      sets: past.sets.map(({ weightKg, durationS, distanceM }) => ({
        id: crypto.randomUUID(),
        kind: 'hold',
        weightKg,
        durationS,
        distanceM,
        effort: null,
        done: false,
      })),
    };
    return withLoadType(hold, loadType);
  }
  if (measure !== undefined) return null;
  const lift: LiftDraftExercise = {
    ...identity,
    modality: 'lift',
    loadType,
    target: null,
    sets: past.sets.map(({ weightKg, reps, isWarmup }) => ({
      id: crypto.randomUUID(),
      weightKg,
      reps,
      isWarmup,
      effort: null,
      done: false,
    })),
  };
  return withLoadType(lift, loadType);
}

export function startDraftFromPastWorkout(
  pastExercises: readonly PastExercise[],
  exercisesById: ReadonlyMap<string, RepeatableExercise>,
  now: Date,
): { draft: WorkoutDraft; skippedExerciseIds: string[] } {
  const skippedExerciseIds: string[] = [];
  const exercises = pastExercises.flatMap((past): DraftExercise[] => {
    const repeated = repeatedExercise(past, exercisesById.get(past.exerciseId));
    if (repeated === null) skippedExerciseIds.push(past.exerciseId);
    return repeated === null ? [] : [repeated];
  });
  return {
    draft: { ...startDraft(), startedAt: now.toISOString(), exercises: withValidSupersets(exercises) },
    skippedExerciseIds,
  };
}
