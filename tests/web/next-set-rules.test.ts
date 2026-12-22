import { describe, expect, it } from 'vitest';
import { nextSet } from '../../web/src/features/workout/next-set-rules.ts';
import type { DraftExercise, DraftSet, WorkoutDraft } from '../../web/src/offline/draft-format.ts';

const liftSet = (overrides: Partial<DraftSet> = {}): DraftSet => ({
  id: 'next',
  weightKg: 67.5,
  reps: 3,
  effort: null,
  done: false,
  isWarmup: false,
  ...overrides,
});

function draftOf(...exercises: DraftExercise[]): WorkoutDraft {
  return {
    sessionId: 'session',
    startedAt: '2026-10-01T10:00:00.000Z',
    finishedAt: null,
    programDayId: null,
    programLabel: null,
    exercises,
  };
}

const bench = (sets: DraftSet[], loadType: 'external' | 'bodyweight' | 'bodyweight_plus' = 'external') => ({
  clientId: 'card-bench',
  exerciseId: 'bench',
  name: 'Bench Press',
  modality: 'lift' as const,
  loadType,
  target: null,
  sets,
});

const amrap = { ref: 'bench', weightKg: 67.5, reps: 3, minReps: null, amrap: true };

describe('nextSet', () => {
  it('names the load and reps of the first set after the last done one', () => {
    const done = liftSet({ id: 'done', done: true });
    expect(nextSet(draftOf(bench([done, liftSet()])), 'kg')).toEqual({
      target: '67.5 kg × 3',
      exercise: 'Bench Press',
    });
    expect(nextSet(draftOf(bench([liftSet({ prescription: amrap })])), 'kg')?.target).toBe('67.5 kg × 3+');
    expect(nextSet(draftOf(bench([liftSet({ weightKg: 100 })])), 'lb')?.target).toBe('220.5 lb × 3');
  });

  it('names only reps without a load, and the added load of a weighted bodyweight lift', () => {
    expect(nextSet(draftOf(bench([liftSet()], 'bodyweight')), 'kg')?.target).toBe('3 reps');
    expect(nextSet(draftOf(bench([liftSet({ reps: 1, weightKg: 0 })])), 'kg')?.target).toBe('1 rep');
    expect(nextSet(draftOf(bench([liftSet({ weightKg: 10 })], 'bodyweight_plus')), 'kg')?.target).toBe('+10 kg × 3');
  });

  it('names the time or distance of a hold, and a cardio exercise by name', () => {
    const plank: DraftExercise = {
      clientId: 'card-plank',
      exerciseId: 'plank',
      name: 'Plank',
      modality: 'hold',
      measure: 'time',
      loadType: 'bodyweight',
      sets: [{ id: 'h', kind: 'hold', weightKg: 0, durationS: 60, distanceM: null, effort: null, done: false }],
    };
    expect(nextSet(draftOf(plank), 'kg')).toEqual({ target: '60 s', exercise: 'Plank' });
    const carry: DraftExercise = {
      ...plank,
      name: 'Farmer Carry',
      measure: 'distance',
      loadType: 'external',
      sets: [{ id: 'h', kind: 'hold', weightKg: 24, durationS: null, distanceM: 40, effort: null, done: false }],
    };
    expect(nextSet(draftOf(carry), 'kg')).toEqual({ target: '24 kg × 40 m', exercise: 'Farmer Carry' });
    const run: DraftExercise = {
      clientId: 'card-run',
      exerciseId: 'run',
      name: 'Running',
      modality: 'cardio',
      activity: { paceUnit: 'per_km', referencePaceSPerKm: 360, maxEffort: 'max', tracksDistance: true, shares: [] },
      sets: [{ id: 'r', kind: 'cardio', durationS: 600, distanceM: null, interval: null, effort: null, done: false }],
    };
    expect(nextSet(draftOf(run), 'kg')).toEqual({ target: 'Running', exercise: null });
  });

  it('has nothing to name once every set is done', () => {
    expect(nextSet(draftOf(bench([liftSet({ done: true })])), 'kg')).toBeNull();
    expect(nextSet(draftOf(), 'kg')).toBeNull();
  });
});
