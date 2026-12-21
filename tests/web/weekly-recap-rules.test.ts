import { describe, expect, it } from 'vitest';
import { type Exercise } from '../../web/src/lib/exercises/catalog-rules.ts';
import {
  recapCardWeek,
  recapWeekFrom,
  weeklyRecapView,
  type WeeklyRecap,
  type WeeklyRecapSessionRow,
} from '../../web/src/lib/stats/weekly-recap-rules.ts';

const WEEK = '2026-12-14';

function workout(localDate: string, overrides: Partial<WeeklyRecapSessionRow> = {}): WeeklyRecapSessionRow {
  return {
    local_date: localDate,
    history_only: false,
    xp_by_skill: { chest: 100 },
    volume_kg: 1000,
    level_ups: [],
    prs: [],
    record_loads: {},
    drops: [],
    ...overrides,
  };
}

function lift(exerciseId: string, loadKg: number, previousLoadKg: number | null, setId = 's') {
  return {
    kind: 'rep_max' as const,
    exerciseId,
    setId,
    reps: 5,
    loadKg,
    previousLoadKg,
    previousReps: null,
  };
}

const EXERCISES = new Map(
  [
    { id: 'bench', name: 'Bench press', modality: 'lift', loadType: 'external' },
    { id: 'pullup', name: 'Pull-up', modality: 'lift', loadType: 'bodyweight_plus' },
    { id: 'squat', name: 'Back squat', modality: 'lift', loadType: 'external' },
  ].map((exercise) => [exercise.id, exercise as unknown as Exercise]),
);
const SKILL_NAMES = new Map([
  ['chest', 'Chest'],
  ['legs', 'Legs'],
]);

function viewOf(recap: Partial<WeeklyRecap>) {
  return weeklyRecapView({
    weekStart: WEEK,
    recap: { sessions: [], goal_weeks: [], ...recap },
    skillNames: SKILL_NAMES,
    exercisesById: EXERCISES,
    unit: 'kg',
  });
}

describe('recapWeekFrom', () => {
  it('opens the Monday week of a past day', () => {
    expect(recapWeekFrom('2026-12-09', '2026-12-21')).toBe('2026-12-07');
  });

  it.each(['latest', undefined, '2026-13-45', '2026-02-31', '2026-12-21', '2027-05-03'])(
    'falls back to the last finished week for %s',
    (asked) => {
      expect(recapWeekFrom(asked, '2026-12-23')).toBe(WEEK);
    },
  );
});

describe('recapCardWeek', () => {
  const trained = ['2026-12-20', '2026-12-21'];

  it('offers last week from Monday until it has been seen', () => {
    expect(recapCardWeek('2026-12-21', trained, null)).toBe(WEEK);
    expect(recapCardWeek('2026-12-27', trained, '2026-12-07')).toBe(WEEK);
    expect(recapCardWeek('2026-12-21', trained, WEEK)).toBeNull();
  });

  it('offers nothing for a week without workouts or before the data is loaded', () => {
    expect(recapCardWeek('2026-12-21', ['2026-12-21', '2026-12-13'], null)).toBeNull();
    expect(recapCardWeek('2026-12-21', undefined, null)).toBeNull();
    expect(recapCardWeek(null, trained, null)).toBeNull();
  });
});

describe('weeklyRecapView', () => {
  it('is empty for a week without workouts, even when the week before had some', () => {
    expect(viewOf({ sessions: [workout('2026-12-10')] })).toBeNull();
  });

  it('adds up XP by skill, highest first, and leaves the week before to the comparison', () => {
    const view = viewOf({
      sessions: [
        workout('2026-12-10', { xp_by_skill: { chest: 50 } }),
        workout('2026-12-14', { xp_by_skill: { chest: 100, legs: 20 } }),
        workout('2026-12-20', { xp_by_skill: { legs: 300 } }),
      ],
    });
    expect(view?.xp).toBe(420);
    expect(view?.skills).toEqual([
      { key: 'legs', name: 'Legs', xp: 320 },
      { key: 'chest', name: 'Chest', xp: 100 },
    ]);
    expect(view?.compare.rows).toEqual([
      { label: 'Workouts', current: '2', previous: '1', change: '+1' },
      { label: 'Volume', current: '2,000 kg', previous: '1,000 kg', change: '+1,000 kg' },
      { label: 'PRs', current: '0', previous: '0', change: 'No change' },
      { label: 'XP', current: '420', previous: '50', change: '+370' },
    ]);
  });

  it('counts a history-only workout but not its XP', () => {
    const view = viewOf({ sessions: [workout('2026-12-15', { history_only: true })] });
    expect(view?.workoutsText).toBe('1 workout');
    expect(view?.xp).toBe(0);
    expect(view?.skills).toEqual([]);
  });

  it('folds several level-ups of one skill into one line', () => {
    const view = viewOf({
      sessions: [
        workout('2026-12-15', { level_ups: [{ skill: 'chest', from: 10, to: 11 }] }),
        workout('2026-12-17', {
          level_ups: [
            { skill: 'chest', from: 11, to: 13 },
            { skill: 'legs', from: 4, to: 5 },
          ],
        }),
      ],
    });
    expect(view?.levelUps).toEqual(['Chest 10 to 13', 'Legs 4 to 5']);
  });

  it('calls out the record with the biggest relative gain over a first-ever record', () => {
    const view = viewOf({
      sessions: [
        workout('2026-12-15', { prs: [lift('squat', 200, null), lift('squat', 105, 100)] }),
        workout('2026-12-16', { prs: [lift('bench', 66, 60)] }),
      ],
    });
    expect(view?.records).toEqual({ count: 3, best: 'Bench press: 5RM 66 kg (was 60 kg)' });
  });

  it('ranks a weighted bodyweight lift by the total load moved, not the added weight', () => {
    const smallGain = viewOf({
      sessions: [
        workout('2026-12-15', { prs: [lift('pullup', 5, 2.5, 'light')], record_loads: { light: 85 } }),
        workout('2026-12-16', { prs: [lift('bench', 120, 100, 'heavy')], record_loads: { heavy: 120 } }),
      ],
    });
    expect(smallGain?.records?.best).toBe('Bench press: 5RM 120 kg (was 100 kg)');

    const fromNoAddedWeight = viewOf({
      sessions: [
        workout('2026-12-15', { prs: [lift('bench', 102.5, 100, 'heavy')], record_loads: { heavy: '102.5' } }),
        workout('2026-12-16', { prs: [lift('pullup', 20, 0, 'light')], record_loads: { light: 100 } }),
      ],
    });
    expect(fromNoAddedWeight?.records?.best).toBe('Pull-up: 5RM +20 kg (was +0 kg)');
  });

  it('shows the best drop in the order the loot reveal uses, any pet above the rest', () => {
    const view = viewOf({
      sessions: [
        workout('2026-12-15', { drops: [{ name: 'Belt', rarity: 'legendary', kind: 'gear' }] }),
        workout('2026-12-16', {
          drops: [
            { name: 'Chalk', rarity: 'common', kind: 'material' },
            { name: 'Pec Pelican', rarity: 'rare', kind: 'pet' },
          ],
        }),
      ],
    });
    expect(view?.rarestDrop).toEqual({ name: 'Pec Pelican', rarity: 'rare', kind: 'pet' });
    expect(viewOf({ sessions: [workout(WEEK)] })?.rarestDrop).toBeNull();
  });

  const goalWeek = (week_start: string, sessions: number, goal: number | null = 3) => ({
    week_start,
    goal,
    sessions,
    is_current: false,
  });

  it.each([
    ['met with a streak', [goalWeek('2026-12-07', 3), goalWeek(WEEK, 4)], 'Goal met: 4 of 3. 2 week streak.'],
    [
      'missed, ending a streak',
      [goalWeek('2026-12-07', 3), goalWeek(WEEK, 1)],
      'Goal missed: 1 of 3. Your 1 week streak ended.',
    ],
    ['missed without a streak', [goalWeek('2026-12-07', 0), goalWeek(WEEK, 1)], 'Goal missed: 1 of 3.'],
    ['no goal that week', [goalWeek(WEEK, 1, null)], null],
    ['no goal ever', [], null],
    [
      'ignores later weeks',
      [goalWeek(WEEK, 3), { ...goalWeek('2026-12-21', 3), is_current: true }],
      'Goal met: 3 of 3. 1 week streak.',
    ],
  ])('says how the goal went: %s', (_case, goal_weeks, expected) => {
    expect(viewOf({ sessions: [workout(WEEK)], goal_weeks })?.goalText ?? null).toBe(expected);
  });
});
