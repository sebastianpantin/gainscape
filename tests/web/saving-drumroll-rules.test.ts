import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  finishProblemSeen,
  savingStage,
  tallyShare,
  tallyStats,
  workoutTally,
} from '../../web/src/features/workout/saving-drumroll-rules.ts';
import type { SetPreview } from '../../web/src/features/workout/xp-preview.ts';
import type { DraftSet, LiftDraftExercise } from '../../web/src/offline/draft-format.ts';

const sending = { kind: 'syncing' as const, attempt: 0, lastProblem: null };
const start = { leftAtStartMs: 5_000, offlineAtStart: false, problemSeen: false, holding: true, status: sending };

describe('savingStage', () => {
  it('lifts through the wait and racks the bar while the first send is under way', () => {
    expect(savingStage(start)).toBe('lifting');
    expect(savingStage({ ...start, holding: false })).toBe('racked');
  });

  it('stays plain offline, after a problem, and when the wait was already over', () => {
    expect(savingStage({ ...start, offlineAtStart: true })).toBe('plain');
    expect(savingStage({ ...start, holding: false, problemSeen: true })).toBe('plain');
    expect(savingStage({ ...start, leftAtStartMs: 0 })).toBe('plain');
  });

  it('stays plain in every state that is not a first send', () => {
    for (const status of [
      { kind: 'syncing' as const, attempt: 1, lastProblem: null },
      { kind: 'syncing' as const, attempt: 1, lastProblem: 'offline' },
      { kind: 'stalled' as const, reason: 'internal' },
      { kind: 'rejected' as const, reason: 'invalid_payload' },
    ])
      expect(savingStage({ ...start, holding: false, status })).toBe('plain');
  });
});

describe('finishProblemSeen', () => {
  it('is any state that asks the lifter to read something', () => {
    expect(finishProblemSeen(sending)).toBe(false);
    expect(finishProblemSeen({ kind: 'idle' })).toBe(false);
    expect(finishProblemSeen({ ...sending, lastProblem: 'offline' })).toBe(true);
    expect(finishProblemSeen({ kind: 'stalled', reason: 'internal' })).toBe(true);
    expect(finishProblemSeen({ kind: 'rejected', reason: 'invalid_payload' })).toBe(true);
  });
});

describe('tallyShare', () => {
  it('starts at nothing, moves only while the bar goes up and is complete at the last lockout', () => {
    expect(tallyShare(0)).toBe(0);
    expect(tallyShare(0.2)).toBeCloseTo(tallyShare(0.3));
    expect(tallyShare(0.3)).toBeGreaterThan(0);
    expect(tallyShare(0.55)).toBeLessThan(1);
    expect(tallyShare(0.75)).toBe(1);
    expect(tallyShare(1)).toBe(1);
  });

  it('never goes back', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (a, b) => {
        expect(tallyShare(Math.min(a, b))).toBeLessThanOrEqual(tallyShare(Math.max(a, b)));
      }),
    );
  });
});

describe('workoutTally', () => {
  const set = (over: Partial<DraftSet> = {}): DraftSet => ({
    id: 'set',
    weightKg: 100,
    reps: 5,
    isWarmup: false,
    effort: null,
    done: true,
    ...over,
  });
  const lift = (loadType: LiftDraftExercise['loadType'], sets: DraftSet[]): LiftDraftExercise => ({
    clientId: loadType,
    exerciseId: loadType,
    name: loadType,
    modality: 'lift',
    loadType,
    target: null,
    sets,
  });
  const preview = (xp: number): SetPreview => ({ xp, basis: 'logged', estimatedRirForXp: null });

  it('adds up the ticked sets, their volume without warm-ups, and the predicted XP', () => {
    const exercises = [
      lift('external', [set({ isWarmup: true, weightKg: 20 }), set(), set({ done: false })]),
      lift('bodyweight', [set({ weightKg: 0, reps: 10 })]),
    ];
    const previews = [[preview(0), preview(120), preview(99)], [preview(30)]];
    expect(workoutTally(exercises, previews, 80)).toEqual({ sets: 3, volumeKg: 1300, xp: 150 });
  });

  it('leaves out bodyweight volume while the bodyweight is unknown', () => {
    const exercises = [lift('bodyweight', [set({ weightKg: 0 })]), lift('external', [set()])];
    expect(workoutTally(exercises, [[preview(1)], [preview(2)]], null).volumeKg).toBe(500);
  });
});

describe('tallyStats', () => {
  it('shows each number on its way up beside where it ends, in the chosen unit', () => {
    const tally = { sets: 3, volumeKg: 1000, xp: 1200 };
    expect(tallyStats(tally, 0.5, 'lb')).toEqual([
      { label: 'Sets', shown: '2', final: '3' },
      { label: 'Volume', shown: '1,102 lb', final: '2,205 lb' },
      { label: 'XP', shown: '~600', final: '~1,200' },
    ]);
    expect(tallyStats(tally, 1, 'kg').map((stat) => stat.shown)).toEqual(['3', '1,000 kg', '~1,200']);
  });

  it('leaves out what this workout has none of', () => {
    expect(tallyStats({ sets: 2, volumeKg: 0, xp: 0 }, 1, 'kg').map((stat) => stat.label)).toEqual(['Sets']);
  });
});
