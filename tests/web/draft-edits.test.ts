import { describe, expect, it } from 'vitest';
import {
  type HoldDraftExercise,
  type LiftDraftExercise,
  type WorkoutDraft,
} from '../../web/src/offline/draft-format.ts';
import {
  addCardioExercise,
  addExercise,
  addHoldExercise,
  addSet,
  addWarmupSets,
  canSwapExercise,
  firstWorkingSet,
  canQuickFill,
  fillWorkingSets,
  insertWarmupDrills,
  mostQuickFillSets,
  removeExercise,
  seedUntouchedSet,
  swapExercise,
  toggleSetDone,
} from '../../web/src/offline/draft-edits.ts';
import { type CatalogEntry, startDraftFromDay } from '../../web/src/offline/draft-starts.ts';
import { canAddSet, removeSet, updateSet } from '../../web/src/lib/workout/exercise-edit-rules.ts';
import { MAX_SETS_PER_SESSION } from '../../supabase/functions/_shared/domain/types.ts';
import { cardioExercise, liftsOf, workout } from './draft-fixtures.ts';

const NO_PROGRESSION = { kind: 'none' } as const;

describe('planned set editing', () => {
  const planned = startDraftFromDay(
    {
      id: 'day',
      name: 'Push',
      programName: 'PPL',
      exercises: [
        { exerciseId: 'bench', targetSets: 2, targetRepsMin: 8, targetRepsMax: 12, progression: NO_PROGRESSION },
      ],
    },
    new Map<string, CatalogEntry>([['bench', { name: 'Bench', loadType: 'external', archived: false }]]),
    new Map(),
    new Date(),
  ).draft;
  const setId = planned.exercises[0].sets[0].id;

  it('lets the Done toggle undo itself', () => {
    const done = toggleSetDone(planned, 0, setId);
    expect(done.exercises[0].sets[0].done).toBe(true);
    expect(toggleSetDone(done, 0, setId).exercises[0].sets[0].done).toBe(false);
  });

  it('swaps an exercise with no done sets, keeping the target and set count and resetting weights', () => {
    const heavy = updateSet(planned, 0, setId, { weightKg: 100 });
    const swapped = swapExercise(heavy, 0, { id: 'dip', name: 'Dip', loadType: 'bodyweight' });
    expect(swapped?.exercises[0]).toMatchObject({
      exerciseId: 'dip',
      name: 'Dip',
      loadType: 'bodyweight',
      target: { sets: 2, repsMin: 8, repsMax: 12 },
    });
    expect(liftsOf(swapped)[0].sets.map((set) => set.weightKg)).toEqual([0, 0]);
  });

  it('refuses a swap once a set is done', () => {
    const done = toggleSetDone(planned, 0, setId);
    expect(canSwapExercise(done, 0)).toBe(false);
    expect(swapExercise(done, 0, { id: 'dip', name: 'Dip', loadType: 'bodyweight' })).toBeNull();
  });

  it('plans every set as a working set', () => {
    expect(liftsOf(planned)[0].sets.map((set) => set.isWarmup)).toEqual([false, false]);
  });

  it('marks a set as a warm-up and back', () => {
    const warmup = updateSet(planned, 0, setId, { isWarmup: true });
    expect(liftsOf(warmup)[0].sets.map((set) => set.isWarmup)).toEqual([true, false]);
    expect(liftsOf(updateSet(warmup, 0, setId, { isWarmup: false }))[0].sets[0].isWarmup).toBe(false);
  });

  it('adds a working set after a warm-up', () => {
    const warmup = updateSet(planned, 0, planned.exercises[0].sets[1].id, { isWarmup: true });
    expect(liftsOf(addSet(warmup, 0))[0].sets.at(-1)?.isWarmup).toBe(false);
  });

  it('puts generated warm-ups before the sets as planned warm-up sets', () => {
    const withWarmups = addWarmupSets(planned, 0, [
      { weightKg: 20, reps: 10 },
      { weightKg: 40, reps: 5 },
    ]);
    const sets = liftsOf(withWarmups)[0].sets;
    expect(sets.map(({ weightKg, reps, isWarmup, done, effort }) => [weightKg, reps, isWarmup, done, effort])).toEqual([
      [20, 10, true, false, null],
      [40, 5, true, false, null],
      [20, 8, false, false, null],
      [20, 8, false, false, null],
    ]);
    expect(new Set(sets.map((set) => set.id)).size).toBe(4);
  });

  it('finds the first working set after the warm-ups', () => {
    const [first, second] = planned.exercises[0].sets;
    const warmedUp = updateSet(updateSet(planned, 0, first.id, { isWarmup: true }), 0, second.id, { weightKg: 90 });
    expect(firstWorkingSet(liftsOf(warmedUp)[0])?.weightKg).toBe(90);
    const allWarmups = updateSet(warmedUp, 0, second.id, { isWarmup: true });
    expect(firstWorkingSet(liftsOf(allWarmups)[0])).toBeUndefined();
  });

  it('adds sets with + Add set as not done yet', () => {
    const added = addSet(planned, 0);
    expect(added.exercises[0].sets.at(-1)?.done).toBe(false);
  });

  it('seeds a set with last session values only while it is untouched', () => {
    const empty = workout({ exercises: [{ ...liftsOf(planned)[0], sets: [] }] });
    const added = addSet(empty, 0);
    const original = liftsOf(added)[0].sets[0];
    const seed = { weightKg: 72.5, reps: 6 };
    const seeded = seedUntouchedSet(added, 0, original, seed);
    expect(liftsOf(seeded)[0].sets[0]).toEqual({ ...original, ...seed });

    const edited = updateSet(added, 0, original.id, { reps: 3 });
    expect(seedUntouchedSet(edited, 0, original, seed)).toBe(edited);
    const ticked = toggleSetDone(added, 0, original.id);
    expect(seedUntouchedSet(ticked, 0, original, seed)).toBe(ticked);
    const warmup = updateSet(added, 0, original.id, { isWarmup: true });
    expect(seedUntouchedSet(warmup, 0, original, seed)).toBe(warmup);
    const removed = removeSet(added, 0, original.id);
    expect(seedUntouchedSet(removed, 0, original, seed)).toBe(removed);
  });

  it('seeds the first set of an exercise and copies the previous set after that', () => {
    const empty = workout({ exercises: [{ ...liftsOf(planned)[0], sets: [] }] });
    const seeded = addSet(empty, 0, { weightKg: 72.5, reps: 6 });
    expect(liftsOf(seeded)[0].sets.map(({ weightKg, reps }) => [weightKg, reps])).toEqual([[72.5, 6]]);
    const next = addSet(seeded, 0, { weightKg: 100, reps: 1 });
    expect(liftsOf(next)[0].sets.map(({ weightKg, reps }) => [weightKg, reps])).toEqual([
      [72.5, 6],
      [72.5, 6],
    ]);
  });
});

describe('fillWorkingSets', () => {
  const liftAt = (draft: WorkoutDraft, index: number) => {
    const exercise = draft.exercises[index];
    if (exercise.modality !== 'lift') throw new Error('expected a lift');
    return exercise;
  };
  const freshBench = () => {
    const lift = liftAt(workout(), 0);
    return workout({ exercises: [{ ...lift, sets: [{ ...lift.sets[0], done: false }] }] });
  };

  it('turns a fresh lift into the count of done sets at its weight and the reps', () => {
    const filled = liftAt(fillWorkingSets(freshBench(), 0, 3, 5), 0);
    expect(filled.sets.map(({ id, weightKg, reps, done, effort }) => ({ id, weightKg, reps, done, effort }))).toEqual([
      { id: 'set-a', weightKg: 60, reps: 5, done: true, effort: { type: 'level', level: 'hard' } },
      { id: expect.any(String), weightKg: 60, reps: 5, done: true, effort: null },
      { id: expect.any(String), weightKg: 60, reps: 5, done: true, effort: null },
    ]);
    expect(new Set(filled.sets.map((set) => set.id)).size).toBe(3);
  });

  it('keeps a set already ticked done as logged', () => {
    const lift = liftAt(workout(), 0);
    const logged = { ...lift.sets[0], reps: 5, done: true };
    const draft = workout({ exercises: [{ ...lift, sets: [logged] }] });
    const sets = liftAt(fillWorkingSets(draft, 0, 3, 8), 0).sets;
    expect(sets[0]).toEqual(logged);
    expect(sets.slice(1).map(({ reps, done }) => [reps, done])).toEqual([
      [8, true],
      [8, true],
    ]);
  });

  it('leaves warm-ups alone and starts an empty lift at the default weight', () => {
    const warmup = { id: 'w', weightKg: 20, reps: 10, effort: null, done: false, isWarmup: true, prescription: null };
    const draft = workout({ exercises: [{ ...liftAt(workout(), 0), sets: [warmup] }] });
    const sets = liftAt(fillWorkingSets(draft, 0, 3, 8), 0).sets;
    expect(sets[0]).toEqual(warmup);
    expect(sets.slice(1).map(({ weightKg, reps, done, isWarmup }) => [weightKg, reps, done, isWarmup])).toEqual([
      [20, 8, true, false],
      [20, 8, true, false],
      [20, 8, true, false],
    ]);
  });

  it('only fills a fresh freestyle lift, so logged sets and program sets stay as they are', () => {
    expect(canQuickFill(liftAt(freshBench(), 0))).toBe(true);
    expect(canQuickFill(liftAt(workout(), 0))).toBe(false);
    expect(fillWorkingSets(workout(), 0, 3, 5)).toEqual(workout());
    const lift = liftAt(freshBench(), 0);
    const prescribed = {
      ...lift.sets[0],
      prescription: { ref: 't1-1', weightKg: 60, reps: 3, minReps: null, amrap: true },
    };
    const programDraft = workout({ exercises: [{ ...lift, sets: [prescribed] }] });
    expect(canQuickFill(liftAt(programDraft, 0))).toBe(false);
    expect(fillWorkingSets(programDraft, 0, 3, 8)).toEqual(programDraft);
  });

  it('does not quick fill a lift that is part of a superset', () => {
    const grouped = { ...liftAt(freshBench(), 0), supersetId: 'g' };
    expect(canQuickFill(grouped)).toBe(false);
    expect(fillWorkingSets(workout({ exercises: [grouped] }), 0, 3, 8).exercises).toEqual([grouped]);
  });
});

describe('superset leftovers', () => {
  function supersetIdsOf(draft: WorkoutDraft | null): (string | null | undefined)[] {
    return liftsOf(draft).map((lift) => lift.supersetId);
  }

  function undone(exercise: LiftDraftExercise, supersetId: string | null): LiftDraftExercise {
    return { ...exercise, supersetId, sets: exercise.sets.map((set) => ({ ...set, done: false })) };
  }

  const [bench, row] = liftsOf(workout());

  it('ungroups the member left alone when its partner is removed', () => {
    const singleSetBench = { ...bench, sets: bench.sets.slice(0, 1) };
    const draft = workout({ exercises: [undone(singleSetBench, 'g'), undone(row, 'g')] });
    const removed = removeExercise(draft, 1);
    expect(supersetIdsOf(removed)).toEqual([null]);
    expect(canQuickFill(liftsOf(removed)[0])).toBe(true);
  });

  it('keeps a group that still has two members after a removal', () => {
    const draft = workout({ exercises: [undone(bench, 'g'), undone(row, 'g'), undone(row, 'g')] });
    expect(supersetIdsOf(removeExercise(draft, 0))).toEqual(['g', 'g']);
  });

  it('drops a lone superset id when an exercise is swapped', () => {
    const draft = workout({ exercises: [undone(bench, 'g'), undone(row, null)] });
    const swapped = swapExercise(draft, 0, { id: 'dip', name: 'Dip', loadType: 'bodyweight' });
    expect(supersetIdsOf(swapped)).toEqual([null, null]);
  });
});

describe('set limit', () => {
  const liftWithSets = (count: number): LiftDraftExercise => ({
    clientId: 'card-squat',
    exerciseId: 'squat',
    name: 'Squat',
    modality: 'lift',
    loadType: 'external',
    target: null,
    supersetId: null,
    sets: Array.from({ length: count }, (_, index) => ({
      id: `squat-${index}`,
      weightKg: 100,
      reps: 5,
      effort: null,
      done: true,
      isWarmup: false,
      prescription: null,
    })),
  });
  const freshLift = (): LiftDraftExercise => ({ ...liftWithSets(0), clientId: 'card-press', exerciseId: 'press' });
  const fullDraft = () => workout({ exercises: [liftWithSets(MAX_SETS_PER_SESSION - 2), cardioExercise()] });

  it('allows a set only while the workout holds fewer sets than the server accepts', () => {
    expect(canAddSet(workout({ exercises: [liftWithSets(MAX_SETS_PER_SESSION - 1)] }))).toBe(true);
    expect(canAddSet(fullDraft())).toBe(false);
  });

  it('adds no set or bout once the workout is full', () => {
    expect(addSet(fullDraft(), 0)).toEqual(fullDraft());
    expect(addSet(fullDraft(), 1)).toEqual(fullDraft());
  });

  it('adds no bout and no cardio exercise once the bouts add up to 12 hours, but still adds a lift', () => {
    const twelveHours = workout({
      exercises: [cardioExercise({ sets: [{ ...cardioExercise().sets[0], durationS: 43_200 }] })],
    });
    expect(addSet(twelveHours, 0)).toBe(twelveHours);
    expect(addCardioExercise(twelveHours, 'row', 'Rowing', cardioExercise().activity)).toBe(twelveHours);
    const withLift = addSet(addExercise(twelveHours, 'press', 'Press', 'external'), 1);
    expect(withLift.exercises[1].sets).toHaveLength(1);
  });

  it('adds no lift or hold exercise once the workout holds as many sets as the server accepts', () => {
    const full = workout({ exercises: [liftWithSets(MAX_SETS_PER_SESSION)] });
    expect(addExercise(full, 'press', 'Press', 'external')).toBe(full);
    expect(addHoldExercise(full, 'plank', 'Plank', 'bodyweight', 'time')).toBe(full);
  });

  it('adds no warm-ups that would not fit', () => {
    const draft = workout({ exercises: [liftWithSets(MAX_SETS_PER_SESSION - 1)] });
    const warmups = [
      { weightKg: 20, reps: 10 },
      { weightKg: 60, reps: 5 },
    ];
    expect(addWarmupSets(draft, 0, warmups)).toEqual(draft);
    expect(addWarmupSets(draft, 0, warmups.slice(0, 1)).exercises[0].sets).toHaveLength(MAX_SETS_PER_SESSION);
  });

  it('quick fills only up to the set limit', () => {
    const draft = workout({ exercises: [liftWithSets(MAX_SETS_PER_SESSION - 2), freshLift()] });
    expect(fillWorkingSets(draft, 1, 5, 8).exercises[1].sets).toHaveLength(2);
  });

  it('offers a quick fill of only as many working sets as still fit', () => {
    const nearlyFull = workout({ exercises: [liftWithSets(MAX_SETS_PER_SESSION - 2), freshLift()] });
    expect(mostQuickFillSets(nearlyFull, 1)).toBe(2);
    const oneWorkingSet = { ...freshLift(), sets: liftWithSets(1).sets };
    const full = workout({ exercises: [liftWithSets(MAX_SETS_PER_SESSION - 1), oneWorkingSet] });
    expect(mostQuickFillSets(full, 1)).toBe(1);
    expect(mostQuickFillSets(workout({ exercises: [freshLift()] }), 0)).toBe(20);
    expect(mostQuickFillSets(workout({ exercises: [liftWithSets(MAX_SETS_PER_SESSION), freshLift()] }), 1)).toBe(0);
  });
});

describe('the exact shape of what a draft adds, swaps and removes', () => {
  const plank: HoldDraftExercise = {
    clientId: 'card-plank',
    exerciseId: 'plank',
    name: 'Plank',
    modality: 'hold',
    measure: 'time',
    loadType: 'external',
    sets: [
      {
        id: 'hold-a',
        kind: 'hold',
        weightKg: 10,
        durationS: 45,
        distanceM: null,
        effort: { type: 'level', level: 'hard' },
        done: false,
      },
    ],
  };

  it('adds a not-done working lift set copying the last set, with no prescription', () => {
    expect(addSet(workout(), 1).exercises[1].sets.at(-1)).toStrictEqual({
      id: expect.any(String),
      weightKg: 55,
      reps: 9,
      effort: null,
      done: false,
      isWarmup: false,
    });
  });

  it('seeds a first lift set from the last session only when the exercise has no set yet', () => {
    const empty = addExercise(workout({ exercises: [] }), 'squat', 'Squat', 'external');
    expect(addSet(empty, 0, { weightKg: 100, reps: 3 }).exercises[0].sets).toStrictEqual([
      { id: expect.any(String), weightKg: 100, reps: 3, effort: null, done: false, isWarmup: false },
    ]);
    expect(addSet(empty, 0).exercises[0].sets[0]).toMatchObject({ weightKg: 20, reps: 8 });
    expect(addSet(workout(), 0, { weightKg: 100, reps: 3 }).exercises[0].sets.at(-1)).toMatchObject({
      weightKg: 60,
      reps: 8,
    });
  });

  it('adds a not-done bout copying the last bout, and a not-done hold copying the last hold without its effort', () => {
    const draft = workout({ exercises: [cardioExercise(), plank] });
    expect(addSet(draft, 0).exercises[0].sets.at(-1)).toStrictEqual({
      id: expect.any(String),
      kind: 'cardio',
      durationS: 600,
      distanceM: null,
      interval: null,
      effort: null,
      done: false,
    });
    expect(addSet(draft, 1).exercises[1].sets.at(-1)).toStrictEqual({
      id: expect.any(String),
      kind: 'hold',
      weightKg: 10,
      durationS: 45,
      distanceM: null,
      effort: null,
      done: false,
    });
  });

  it('adds each kind of exercise empty, under a fresh client id', () => {
    const empty = workout({ exercises: [] });
    expect(addExercise(empty, 'squat', 'Squat', 'external').exercises).toStrictEqual([
      {
        clientId: expect.any(String),
        exerciseId: 'squat',
        name: 'Squat',
        modality: 'lift',
        loadType: 'external',
        target: null,
        sets: [],
      },
    ]);
    const { activity } = cardioExercise();
    expect(addCardioExercise(empty, 'run', 'Running', activity).exercises).toStrictEqual([
      { clientId: expect.any(String), exerciseId: 'run', name: 'Running', modality: 'cardio', activity, sets: [] },
    ]);
    expect(addHoldExercise(empty, 'plank', 'Plank', 'bodyweight', 'time').exercises).toStrictEqual([
      {
        clientId: expect.any(String),
        exerciseId: 'plank',
        name: 'Plank',
        modality: 'hold',
        measure: 'time',
        loadType: 'bodyweight',
        sets: [],
      },
    ]);
  });

  it('swaps an untouched lift to the start weight of its replacement, even for the same load type', () => {
    const untouched = liftsOf(workout())[1];
    const row = { ...untouched, sets: untouched.sets.map((set) => ({ ...set, done: false })) };
    const draft = workout({ exercises: [workout().exercises[0], row] });
    expect(swapExercise(draft, 1, { id: 'press', name: 'Press', loadType: 'external' })?.exercises[1]).toStrictEqual({
      ...row,
      exerciseId: 'press',
      name: 'Press',
      loadType: 'external',
      sets: row.sets.map((set) => ({ ...set, weightKg: 20 })),
    });
    const toBodyweight = liftsOf(swapExercise(draft, 1, { id: 'dip', name: 'Dip', loadType: 'bodyweight' }))[1];
    expect(toBodyweight.sets.map((set) => set.weightKg)).toEqual([0, 0, 0]);
  });

  it('removes an exercise and leaves the others as they were', () => {
    const draft = workout();
    expect(removeExercise(draft, 0).exercises).toStrictEqual([draft.exercises[1]]);
  });
});

describe('insertWarmupDrills', () => {
  const activity = cardioExercise().activity;
  const drills = [
    { id: 'leg-swings', name: 'Leg Swings', activity },
    { id: 'hip-circles', name: 'Hip Circles', activity },
  ];

  it('puts each drill right before the lift as a one-minute bout that is not done yet', () => {
    const draft = workout();
    const inserted = insertWarmupDrills(draft, 1, drills);
    expect(inserted.exercises.map((exercise) => exercise.exerciseId)).toEqual([
      'bench',
      'leg-swings',
      'hip-circles',
      'row',
    ]);
    const drillCards = inserted.exercises.slice(1, 3);
    expect(
      drillCards.map((exercise) => [
        exercise.modality,
        exercise.name,
        exercise.sets.map((bout) => ({ ...bout, id: '' })),
      ]),
    ).toEqual(
      drills.map(({ name }) => [
        'cardio',
        name,
        [{ id: '', kind: 'cardio', durationS: 60, distanceM: null, interval: null, effort: null, done: false }],
      ]),
    );
    expect(new Set(inserted.exercises.map((exercise) => exercise.clientId)).size).toBe(4);
  });

  it('inserts nothing when the drills would not fit the set limit or the 12 hours of bouts', () => {
    const nearlyFullSets = workout({
      exercises: [
        {
          ...liftsOf(workout())[0],
          sets: Array.from({ length: MAX_SETS_PER_SESSION - 1 }, (_, index) => ({
            ...liftsOf(workout())[0].sets[1],
            id: `s${index}`,
          })),
        },
      ],
    });
    expect(insertWarmupDrills(nearlyFullSets, 0, drills)).toBe(nearlyFullSets);
    const nearlyTwelveHours = workout({
      exercises: [
        cardioExercise({ sets: [{ ...cardioExercise().sets[0], durationS: 43_200 - 60 }] }),
        ...workout().exercises,
      ],
    });
    expect(insertWarmupDrills(nearlyTwelveHours, 1, drills)).toBe(nearlyTwelveHours);
    expect(insertWarmupDrills(nearlyTwelveHours, 1, drills.slice(0, 1)).exercises).toHaveLength(4);
  });
});
