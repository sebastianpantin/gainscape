import { type DiaryFacts, xpForLevel } from '@domain/index.ts';
import { describe, expect, it } from 'vitest';
import {
  claimableCountText,
  claimTitleProblemText,
  diaryFactsSchema,
  diaryPages,
} from '../../web/src/lib/diaries/diary-rules.ts';
import { diaryFacts } from '../domain/diary-fixtures.ts';

const FRESH_ADVENTURER = diaryFacts({ counts: { sessions: 5, records: 1, questPoints: 1 } });

function tierOf(key: string, facts: DiaryFacts, claimed: readonly string[] = [], worn: string | null = null) {
  const card = diaryPages(facts, claimed, worn)
    .flatMap((diary) => diary.tiers)
    .find((tier) => tier.key === key);
  if (card === undefined) throw new Error(`no tier ${key}`);
  return card;
}

function progressTextOf(key: string, task: string, facts: DiaryFacts) {
  return tierOf(key, facts).tasks.find((line) => line.text === task)?.progress?.text;
}

describe('diaryPages', () => {
  it('unfolds only the first open tier of each diary for a new lifter', () => {
    for (const diary of diaryPages(diaryFacts(), [], null)) {
      expect(diary.claimedText).toBe('0 of 4 titles');
      expect(diary.tiers.map((tier) => tier.unfolded)).toEqual([true, false, false, false]);
      expect(diary.tiers.map((tier) => tier.tierLabel)).toEqual(['Easy', 'Medium', 'Hard', 'Elite']);
    }
  });

  it('offers a tier once every task is done, and unfolds the next one too', () => {
    const card = tierOf('adventure_easy', FRESH_ADVENTURER);
    expect(card).toMatchObject({ status: 'claimable', summary: 'Easy: ready to claim', unfolded: true, worn: false });
    expect(card.tasks.every((task) => task.done && task.progress === null)).toBe(true);
    expect(tierOf('adventure_medium', FRESH_ADVENTURER)).toMatchObject({
      status: 'open',
      summary: 'Medium: 0 of 5 done',
      unfolded: true,
    });
  });

  it('keeps a claimed tier done even when its workouts are gone', () => {
    const card = tierOf('adventure_easy', diaryFacts(), ['adventure_easy'], 'adventure_easy');
    expect(card).toMatchObject({ status: 'claimed', worn: true, summary: 'Easy: wearing', unfolded: false });
    expect(card.tasks.every((task) => task.done)).toBe(true);
    expect(tierOf('adventure_easy', diaryFacts(), ['adventure_easy'], null).summary).toBe('Easy: claimed');
  });

  it('never shows an unclaimed title as worn', () => {
    expect(tierOf('iron_easy', diaryFacts(), [], 'iron_easy').worn).toBe(false);
  });

  it('writes progress in the unit of the task', () => {
    const facts = diaryFacts({
      loadRatios: [{ exercise: 'barbell_bench_press', reps: 5, ratio: 0.9999 }],
      mostReps: { pull_up: 3 },
      longestHoldS: { dead_hang: 20 },
      longestDistanceM: { running: 4990 },
      counts: { sessions: 120 },
      skillXp: { legs: xpForLevel(50), chest: 0 },
      programCycleWorkouts: { five_three_one: 7 },
    });
    expect(progressTextOf('iron_hard', 'Bench press your bodyweight for 5 reps', facts)).toBe('0.99 / 1× bodyweight');
    expect(progressTextOf('rafters_medium', 'Do 8 pull-ups in one set', facts)).toBe('3 / 8 reps');
    expect(progressTextOf('rafters_easy', 'Hang from the bar for 30 seconds', facts)).toBe('20 / 30 seconds');
    expect(progressTextOf('road_medium', 'Run 5 km in one go', facts)).toBe('4.9 / 5 km');
    expect(progressTextOf('road_elite', 'Run a half marathon, 21.1 km', facts)).toBe('4.9 / 21.1 km');
    expect(progressTextOf('adventure_elite', 'Finish 200 workouts', facts)).toBe('120 / 200');
    expect(progressTextOf('adventure_elite', 'Reach level 50 in every skill', facts)).toBe('1 / 2 skills');
    expect(progressTextOf('adventure_hard', 'Finish a 5/3/1 cycle: 12 of its 16 workouts', facts)).toBe(
      '7 / 12 workouts',
    );
  });

  it('shows no bar for a task that is either done or not', () => {
    expect(tierOf('adventure_easy', diaryFacts()).tasks.map((task) => task.progress !== null)).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe('claimableCountText', () => {
  it('counts the titles waiting, and stays quiet without any or before loading', () => {
    expect(claimableCountText(FRESH_ADVENTURER, [])).toBe('1 title to claim');
    expect(claimableCountText(FRESH_ADVENTURER, ['adventure_easy'])).toBeNull();
    expect(claimableCountText(undefined, [])).toBeNull();
    expect(claimableCountText(FRESH_ADVENTURER, undefined)).toBeNull();
  });
});

describe('diaryFactsSchema', () => {
  it('reads what the server sends and refuses a missing counter', () => {
    expect(diaryFactsSchema.safeParse(FRESH_ADVENTURER).success).toBe(true);
    const counts = Object.fromEntries(Object.entries(FRESH_ADVENTURER.counts).filter(([name]) => name !== 'pets'));
    expect(diaryFactsSchema.safeParse({ ...FRESH_ADVENTURER, counts }).success).toBe(false);
  });
});

describe('claimTitleProblemText', () => {
  const refused = (code: string, details?: unknown) =>
    claimTitleProblemText({ kind: 'http_error', status: 409, code, details });

  it('maps every refusal to a sentence', () => {
    expect(refused('diary_tasks_not_done')).toMatch(/no longer done/);
    expect(refused('title_not_found')).toBe('This title is no longer available.');
    expect(refused('rate_limited')).toMatch(/^Too many titles claimed\./);
    expect(refused('boom')).toBe("Couldn't claim the title. Try again.");
    expect(claimTitleProblemText({ kind: 'retryable', reason: 'offline' })).toMatch(/Check your connection/);
    expect(claimTitleProblemText({ kind: 'needs_sign_in' })).toMatch(/Sign in again/);
    expect(claimTitleProblemText({ kind: 'wrong_account' })).toMatch(/another tab/);
  });
});
