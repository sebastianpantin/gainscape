import { describe, expect, it } from 'vitest';
import { doneSetCount, notDoneSetCount, toggleSetDone } from '../../web/src/offline/draft-edits.ts';
import { draftRecord, parseStoredDraft } from '../../web/src/offline/draft-format.ts';
import {
  type CatalogEntry,
  type PastExercise,
  type PlannedProgression,
  programLabelFor,
  type RepeatableExercise,
  startDraftFromDay,
  startDraftFromPastWorkout,
} from '../../web/src/offline/draft-starts.ts';
import { type LiftSet } from '../../web/src/lib/workout/exercise-edit-rules.ts';
import { completeSessionPayload } from '../../web/src/offline/session-payload.ts';
import { liftsOf } from './draft-fixtures.ts';

const NO_PROGRESSION = { kind: 'none' } as const;

describe('programLabelFor', () => {
  it('joins the program and day names with a dash', () => {
    expect(programLabelFor('Upper Lower', 'Upper A')).toBe('Upper Lower — Upper A');
  });
});

describe('startDraftFromDay with a timed hold', () => {
  const day = {
    id: '66666666-6666-4666-8666-666666666666',
    name: 'Daily',
    programName: 'Patellar Tendon Rehab',
    exercises: [
      {
        exerciseId: 'wall-sit',
        targetSets: 5,
        targetRepsMin: 0,
        targetRepsMax: 0,
        targetDurationS: 45,
        progression: NO_PROGRESSION,
      },
      {
        exerciseId: 'carry',
        targetSets: 2,
        targetRepsMin: 0,
        targetRepsMax: 0,
        targetDurationS: 30,
        progression: NO_PROGRESSION,
      },
      { exerciseId: 'extension', targetSets: 3, targetRepsMin: 12, targetRepsMax: 15, progression: NO_PROGRESSION },
    ],
  };
  const catalog = new Map<string, CatalogEntry>([
    ['wall-sit', { name: 'Wall Sit', loadType: 'bodyweight_plus', measure: 'time', archived: false }],
    ['carry', { name: 'Farmers Carry', loadType: 'external', measure: 'distance', archived: false }],
    ['extension', { name: 'Leg Extension', loadType: 'external', archived: false }],
  ]);
  const started = startDraftFromDay(day, catalog, new Map(), new Date('2026-11-26T10:00:00.000Z'));

  it('plans the target number of not-done hold sets at the target duration', () => {
    const [hold, lift] = started.draft.exercises;
    expect(hold).toMatchObject({
      exerciseId: 'wall-sit',
      modality: 'hold',
      measure: 'time',
      loadType: 'bodyweight_plus',
    });
    expect(hold.sets).toHaveLength(5);
    expect(hold.sets[0]).toMatchObject({ kind: 'hold', weightKg: 0, durationS: 45, distanceM: null, done: false });
    expect(lift).toMatchObject({ exerciseId: 'extension', modality: 'lift' });
  });

  it('skips a planned duration on an exercise that is not a timed hold', () => {
    expect(started.skippedExerciseIds).toEqual(['carry']);
  });
});

describe('startDraftFromDay', () => {
  const day = {
    id: '55555555-5555-4555-8555-555555555555',
    name: 'Upper',
    programName: 'My UL',
    exercises: [
      { exerciseId: 'bench', targetSets: 3, targetRepsMin: 6, targetRepsMax: 10, progression: NO_PROGRESSION },
      { exerciseId: 'pullup', targetSets: 2, targetRepsMin: 5, targetRepsMax: 8, progression: NO_PROGRESSION },
      { exerciseId: 'old', targetSets: 1, targetRepsMin: 10, targetRepsMax: 12, progression: NO_PROGRESSION },
      { exerciseId: 'gone', targetSets: 2, targetRepsMin: 8, targetRepsMax: 12, progression: NO_PROGRESSION },
      { exerciseId: 'dip', targetSets: 2, targetRepsMin: 8, targetRepsMax: 12, progression: NO_PROGRESSION },
    ],
  };
  const catalog = new Map<string, CatalogEntry>([
    ['bench', { name: 'Bench', loadType: 'external', archived: false }],
    ['pullup', { name: 'Pull-up', loadType: 'bodyweight', archived: false }],
    ['old', { name: 'Old Press', loadType: 'external', archived: true }],
    ['dip', { name: 'Weighted Dip', loadType: 'bodyweight_plus', archived: false }],
  ]);
  const lastSets = new Map([
    ['bench', { weightKg: 72.5, reps: 6 }],
    ['pullup', { weightKg: 0, reps: 9 }],
  ]);
  const started = startDraftFromDay(day, catalog, lastSets, new Date('2026-09-30T10:00:00.000Z'));

  it('labels the draft with the program day', () => {
    expect(started.draft).toMatchObject({
      programDayId: day.id,
      programLabel: 'My UL — Upper',
      startedAt: '2026-09-30T10:00:00.000Z',
      finishedAt: null,
    });
  });

  it('plans target.sets not-done sets per exercise with the target', () => {
    expect(started.draft.exercises.map((exercise) => exercise.sets.length)).toEqual([3, 2, 1, 2]);
    expect(liftsOf(started.draft)[0].target).toEqual({ sets: 3, repsMin: 6, repsMax: 10 });
    expect(
      started.draft.exercises.flatMap((exercise): { done: boolean }[] => exercise.sets).every((set) => !set.done),
    ).toBe(true);
    expect(doneSetCount(started.draft)).toBe(0);
    expect(notDoneSetCount(started.draft)).toBe(8);
  });

  it('carries the last logged weight, else 20 kg external or 0 for bodyweight, with reps at the target minimum', () => {
    const [bench, pullup, old, dip] = liftsOf(started.draft);
    expect(bench.sets.map((set) => [set.weightKg, set.reps])).toEqual([
      [72.5, 6],
      [72.5, 6],
      [72.5, 6],
    ]);
    expect(pullup.sets[0]).toMatchObject({ weightKg: 0, reps: 5 });
    expect(old.sets[0]).toMatchObject({ weightKg: 20, reps: 10 });
    expect(dip.sets[0]).toMatchObject({ weightKg: 0, reps: 8 });
  });

  it('starts a day the same way whatever progression its exercises have', () => {
    const plainExercises = (progressions: PlannedProgression[]) =>
      liftsOf(
        startDraftFromDay(
          {
            ...day,
            exercises: day.exercises.map((planned, index) => ({
              ...planned,
              targetRepsMax: planned.targetRepsMin,
              progression: progressions[index % progressions.length],
            })),
          },
          catalog,
          lastSets,
          new Date('2026-09-30T10:00:00.000Z'),
        ).draft,
      ).map((exercise) => ({
        name: exercise.name,
        target: exercise.target,
        sets: exercise.sets.map((set) => ({ ...set, id: 'set' })),
      }));
    const linear: PlannedProgression = { kind: 'linear', incrementKg: 2.5, incrementLb: 5 };
    expect(plainExercises([linear, { kind: 'fixed' }])).toEqual(plainExercises([NO_PROGRESSION]));
  });

  it('labels archived exercises and skips missing ones', () => {
    expect(started.draft.exercises.map((exercise) => exercise.name)).toEqual([
      'Bench',
      'Pull-up',
      'Old Press (archived)',
      'Weighted Dip',
    ]);
    expect(started.skippedExerciseIds).toEqual(['gone']);
  });

  it('sends only the done sets and the day id', () => {
    const [bench] = started.draft.exercises;
    const oneDone = toggleSetDone(started.draft, 0, bench.sets[1].id);
    const payload = completeSessionPayload({ ...oneDone, finishedAt: '2026-09-30T11:00:00.000Z' });
    expect(payload.programDayId).toBe(day.id);
    expect(payload.sets.map((set) => [set.id, set.position])).toEqual([[bench.sets[1].id, 0]]);
  });
});

describe('startDraftFromPastWorkout', () => {
  const activity = {
    paceUnit: 'per_km' as const,
    referencePaceSPerKm: 360,
    maxEffort: 'hard' as const,
    tracksDistance: true,
    shares: [],
  };
  const catalog = new Map<string, RepeatableExercise>([
    ['bench', { name: 'Bench', modality: 'lift', loadType: 'external', archived: false }],
    ['pullup', { name: 'Pull-up', modality: 'lift', loadType: 'bodyweight', archived: false }],
    ['old', { name: 'Old Press', modality: 'lift', loadType: 'external', archived: true }],
    ['carry', { name: 'Farmers Carry', modality: 'lift', loadType: 'external', measure: 'distance', archived: false }],
    ['run', { name: 'Run', modality: 'cardio', activity, archived: false }],
    [
      'rope',
      { name: 'Skipping', modality: 'cardio', activity: { ...activity, tracksDistance: false }, archived: false },
    ],
  ]);
  const liftSet = (id: string, weightKg: number, reps: number, isWarmup = false): LiftSet => ({
    id,
    weightKg,
    reps,
    isWarmup,
    effort: { type: 'level', level: 'hard' },
    pain: 3,
  });
  const lift = (exerciseId: string, sets: LiftSet[]): PastExercise => ({ exerciseId, modality: 'lift', sets });
  const run = (exerciseId: string): PastExercise => ({
    exerciseId,
    modality: 'cardio',
    sets: [
      {
        id: `${exerciseId}-1`,
        kind: 'cardio',
        durationS: 1500,
        distanceM: 5000,
        interval: null,
        effort: { type: 'cardio', level: 'hard' },
        pain: 2,
      },
    ],
  });
  const carry: PastExercise = {
    exerciseId: 'carry',
    modality: 'hold',
    measure: 'distance',
    sets: [{ id: 'c1', kind: 'hold', weightKg: 32, durationS: null, distanceM: 40, effort: null, pain: 1 }],
  };
  const now = new Date('2026-12-22T18:00:00.000Z');
  const repeat = (exercises: PastExercise[]) => startDraftFromPastWorkout(exercises, catalog, now);

  it('opens a fresh workout that belongs to no program or challenge', () => {
    const { draft } = repeat([lift('bench', [liftSet('s1', 60, 5)])]);
    expect(draft).toMatchObject({
      startedAt: '2026-12-22T18:00:00.000Z',
      finishedAt: null,
      programDayId: null,
      programLabel: null,
      program: null,
      challenge: null,
    });
  });

  it('keeps each set as it was logged, not done, with a new id and no effort or pain', () => {
    const { draft } = repeat([
      lift('bench', [liftSet('s1', 40, 8, true), liftSet('s2', 80, 5), liftSet('s3', 82.5, 3)]),
    ]);
    const [bench] = liftsOf(draft);
    expect(bench).toMatchObject({ name: 'Bench', loadType: 'external', target: null });
    expect(bench.sets.map(({ weightKg, reps, isWarmup }) => [weightKg, reps, isWarmup])).toEqual([
      [40, 8, true],
      [80, 5, false],
      [82.5, 3, false],
    ]);
    expect(bench.sets.every((set) => !set.done && set.effort === null && set.pain === undefined)).toBe(true);
    expect(bench.sets.map((set) => set.id)).not.toEqual(expect.arrayContaining(['s1']));
    expect(new Set(bench.sets.map((set) => set.id)).size).toBe(3);
  });

  it('keeps the exercise order, also when an exercise comes back later', () => {
    const { draft } = repeat([
      lift('bench', [liftSet('s1', 60, 5)]),
      lift('pullup', [liftSet('s2', 0, 8)]),
      lift('bench', [liftSet('s3', 50, 12)]),
    ]);
    expect(draft.exercises.map((exercise) => exercise.exerciseId)).toEqual(['bench', 'pullup', 'bench']);
    expect(new Set(draft.exercises.map((exercise) => exercise.clientId)).size).toBe(3);
  });

  it('repeats holds and cardio with their measures', () => {
    const { draft } = repeat([carry, run('run')]);
    expect(draft.exercises[0]).toMatchObject({ modality: 'hold', measure: 'distance', loadType: 'external' });
    expect(draft.exercises[0].sets[0]).toMatchObject({ kind: 'hold', weightKg: 32, durationS: null, distanceM: 40 });
    expect(draft.exercises[1]).toMatchObject({ modality: 'cardio', name: 'Run', activity });
    expect(draft.exercises[1].sets[0]).toMatchObject({
      kind: 'cardio',
      durationS: 1500,
      distanceM: 5000,
      effort: null,
      done: false,
    });
    expect(draft.exercises.flatMap((exercise) => exercise.sets.map((set) => set.pain))).toEqual([undefined, undefined]);
  });

  it('follows the catalog when an exercise became bodyweight or stopped tracking distance', () => {
    const { draft } = repeat([lift('pullup', [liftSet('s1', 10, 6)]), run('rope')]);
    expect(draft.exercises[0].sets[0]).toMatchObject({ weightKg: 0, reps: 6 });
    expect(draft.exercises[1].sets[0]).toMatchObject({ durationS: 1500, distanceM: null });
  });

  it('marks an archived exercise and skips one that is gone or changed kind', () => {
    const { draft, skippedExerciseIds } = repeat([
      lift('old', [liftSet('s1', 30, 10)]),
      lift('gone', [liftSet('s2', 30, 10)]),
      lift('carry', [liftSet('s3', 30, 10)]),
      { ...carry, exerciseId: 'bench' },
      run('bench'),
    ]);
    expect(draft.exercises.map((exercise) => exercise.name)).toEqual(['Old Press (archived)']);
    expect(skippedExerciseIds).toEqual(['gone', 'carry', 'bench', 'bench']);
  });

  it('survives being stored and read back', () => {
    const { draft } = repeat([lift('bench', [liftSet('s1', 60, 5)]), carry, run('run')]);
    const stored = parseStoredDraft(JSON.parse(JSON.stringify(draftRecord('user', 1, draft))), 'user');
    expect(stored).toMatchObject({ kind: 'draft', draft: JSON.parse(JSON.stringify(draft)) as object });
  });
});
