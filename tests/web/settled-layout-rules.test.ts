import { describe, expect, it } from 'vitest';
import { savedGoalForToday, settledSectionCount } from '../../web/src/features/workout/settled-layout-rules.ts';

const TUESDAY = '2026-10-20';
const goal = { weekStart: '2026-10-19', goal: 3, sessionsThisWeek: 1, streakWeeks: 4, nextGoal: null };

describe('settledSectionCount', () => {
  it('counts the sections before the first one that still loads, so a late section never pushes a shown one', () => {
    expect(settledSectionCount([true, true, false, true])).toBe(2);
    expect(settledSectionCount([false, true])).toBe(0);
    expect(settledSectionCount([true, true])).toBe(2);
    expect(settledSectionCount([])).toBe(0);
  });
});

describe('savedGoalForToday', () => {
  it('uses the saved goal within its own week', () => {
    expect(savedGoalForToday(goal, TUESDAY)).toBe(goal);
  });

  it('forgets a goal once its week is over, because the streak and the sessions have changed', () => {
    expect(savedGoalForToday(goal, '2026-10-26')).toBeNull();
  });

  it('carries no goal into later weeks unless one was due to start', () => {
    const off = { ...goal, goal: null, streakWeeks: 0 };
    expect(savedGoalForToday(off, '2026-10-28')).toEqual({ ...off, weekStart: '2026-10-26', sessionsThisWeek: 0 });
    const starting = { ...off, nextGoal: { goal: 3, startsOn: '2026-10-26' } };
    expect(savedGoalForToday(starting, '2026-10-28')).toBeNull();
  });

  it('knows nothing without a saved goal or before the day is known', () => {
    expect(savedGoalForToday(null, TUESDAY)).toBeNull();
    expect(savedGoalForToday(goal, null)).toBeNull();
  });
});
