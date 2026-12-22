import { describe, expect, it } from 'vitest';
import {
  claimableTitles,
  claimedTierCounts,
  DIARIES,
  DIARY_TIERS,
  DIARY_TITLES,
  type DiaryFacts,
  type DiaryGoal,
  diaryTaskProgress,
  diaryTitle,
  missingDiaryTasks,
  xpForLevel,
} from '@domain/index.ts';
import { diaryFacts } from './diary-fixtures.ts';

function progressOf(goal: DiaryGoal, facts: DiaryFacts) {
  return diaryTaskProgress({ text: 'Task', goal }, facts);
}

function titleOf(key: string) {
  const title = diaryTitle(key);
  if (title === null) throw new Error(`no title ${key}`);
  return title;
}

const BENCH_BODYWEIGHT: DiaryGoal = { kind: 'load_ratio', exercise: 'barbell_bench_press', reps: 5, ratio: 1 };

describe('the diary catalog', () => {
  it('gives every tier of every diary its own title and at least two tasks', () => {
    expect(DIARY_TITLES).toHaveLength(DIARIES.length * DIARY_TIERS.length);
    expect(new Set(DIARY_TITLES.map(({ key }) => key)).size).toBe(DIARY_TITLES.length);
    expect(new Set(DIARY_TITLES.map(({ title }) => title)).size).toBe(DIARY_TITLES.length);
    for (const { key, definition } of DIARY_TITLES) {
      expect(definition.tasks.length, key).toBeGreaterThanOrEqual(2);
      expect(new Set(definition.tasks.map(({ text }) => text)).size, key).toBe(definition.tasks.length);
    }
  });

  it('keeps the keys that claims are stored under', () => {
    expect(DIARIES.map(({ key }) => key)).toEqual(['iron', 'rafters', 'road', 'adventure']);
    for (const { key } of DIARY_TITLES) expect(key).toMatch(/^[a-z]+_(easy|medium|hard|elite)$/);
  });

  it('never asks a beginner for a finished tier', () => {
    expect(claimableTitles(diaryFacts(), [])).toEqual([]);
  });
});

describe('diaryTaskProgress', () => {
  it('counts a lift against bodyweight at the asked reps or more', () => {
    const lifted = (reps: number, ratio: number) =>
      progressOf(BENCH_BODYWEIGHT, diaryFacts({ loadRatios: [{ exercise: 'barbell_bench_press', reps, ratio }] }));
    expect(lifted(5, 1)).toEqual({ current: 1, target: 1, done: true });
    expect(lifted(8, 1.1).done).toBe(true);
    expect(lifted(4, 1.5)).toEqual({ current: 0, target: 1, done: false });
    expect(lifted(5, 0.99).done).toBe(false);
  });

  it('ignores the same feat on another lift', () => {
    const facts = diaryFacts({ loadRatios: [{ exercise: 'back_squat', reps: 5, ratio: 2 }] });
    expect(progressOf(BENCH_BODYWEIGHT, facts).done).toBe(false);
  });

  it('reads reps, holds and distances per exercise', () => {
    const facts = diaryFacts({
      mostReps: { pull_up: 8 },
      longestHoldS: { dead_hang: 45 },
      longestDistanceM: { running: 5000 },
    });
    expect(progressOf({ kind: 'reps', exercise: 'pull_up', reps: 8 }, facts).done).toBe(true);
    expect(progressOf({ kind: 'reps', exercise: 'dip', reps: 1 }, facts).current).toBe(0);
    expect(progressOf({ kind: 'hold', exercise: 'dead_hang', seconds: 60 }, facts)).toEqual({
      current: 45,
      target: 60,
      done: false,
    });
    expect(progressOf({ kind: 'distance', exercise: 'running', metres: 5000 }, facts).done).toBe(true);
  });

  it('reads counters and program cycles', () => {
    const facts = diaryFacts({ counts: { questPoints: 4 }, programCycleWorkouts: { five_three_one: 12 } });
    expect(progressOf({ kind: 'count', count: 'questPoints', target: 5 }, facts).done).toBe(false);
    const cycle = (template: string) => progressOf({ kind: 'program_cycle', template, workouts: 12 }, facts).done;
    expect(cycle('five_three_one')).toBe(true);
    expect(cycle('smolov_jr')).toBe(false);
  });

  it('reads levels from skill XP, a skill without XP being level 1', () => {
    const facts = diaryFacts({ skillXp: { legs: xpForLevel(50), chest: xpForLevel(49), arms: 0 } });
    expect(progressOf({ kind: 'total_level', level: 100 }, facts)).toEqual({ current: 100, target: 100, done: true });
    expect(progressOf({ kind: 'every_skill', level: 50 }, facts)).toEqual({ current: 1, target: 3, done: false });
    expect(progressOf({ kind: 'every_skill', level: 1 }, diaryFacts({ skillXp: {} })).done).toBe(false);
  });

  it('accepts gear of the asked tier or a better one', () => {
    const withGear = (gearTiers: DiaryFacts['gearTiers']) =>
      progressOf({ kind: 'gear', tier: 'tempered' }, diaryFacts({ gearTiers })).done;
    expect(withGear(['rookie', 'grinder'])).toBe(false);
    expect(withGear(['tempered'])).toBe(true);
    expect(withGear(['mythic'])).toBe(true);
  });
});

describe('claiming titles', () => {
  const freshAdventurer = diaryFacts({ counts: { sessions: 5, records: 1, questPoints: 1 } });

  it('lists what is missing and offers a title once nothing is', () => {
    const almost = diaryFacts({ counts: { sessions: 5, records: 1 } });
    expect(missingDiaryTasks(titleOf('adventure_easy'), almost).map(({ text }) => text)).toEqual(['Complete a quest']);
    expect(claimableTitles(almost, [])).toEqual([]);
    expect(claimableTitles(freshAdventurer, []).map(({ key }) => key)).toEqual(['adventure_easy']);
  });

  it('offers a claimed title no more', () => {
    expect(claimableTitles(freshAdventurer, ['adventure_easy'])).toEqual([]);
  });

  it('counts the claimed tiers per diary and ignores unknown keys', () => {
    expect(claimedTierCounts([])).toEqual([0, 0, 0, 0]);
    expect(claimedTierCounts(['iron_easy', 'iron_hard', 'road_easy', 'gone_easy'])).toEqual([2, 0, 1, 0]);
  });

  it('knows no title for an unknown or missing key', () => {
    expect(diaryTitle('gone_easy')).toBeNull();
    expect(diaryTitle(null)).toBeNull();
    expect(diaryTitle(undefined)).toBeNull();
  });
});
