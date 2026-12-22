import { type ItemTier, ITEM_TIERS } from './crafting.ts';
import {
  DIARIES,
  DIARY_TIERS,
  type DiaryCount,
  type DiaryDefinition,
  type DiaryGoal,
  type DiaryTask,
  type DiaryTier,
  type DiaryTierDefinition,
} from './diary-catalog.ts';
import { levelForXp } from './levels.ts';
import { FLOAT_TOLERANCE } from './math.ts';

export interface DiaryLoadRatio {
  exercise: string;
  reps: number;
  ratio: number;
}

export interface DiaryFacts {
  bodyweightKnown: boolean;
  loadRatios: readonly DiaryLoadRatio[];
  mostReps: Readonly<Record<string, number>>;
  longestHoldS: Readonly<Record<string, number>>;
  longestDistanceM: Readonly<Record<string, number>>;
  counts: Readonly<Record<DiaryCount, number>>;
  skillXp: Readonly<Record<string, number>>;
  gearTiers: readonly ItemTier[];
  programCycleWorkouts: Readonly<Record<string, number>>;
}

export interface DiaryTaskProgress {
  current: number;
  target: number;
  done: boolean;
}

export interface DiaryTitle {
  key: string;
  title: string;
  diary: DiaryDefinition;
  tier: DiaryTier;
  definition: DiaryTierDefinition;
}

export const DIARY_TITLES: readonly DiaryTitle[] = DIARIES.flatMap((diary) =>
  DIARY_TIERS.map((tier) => ({
    key: `${diary.key}_${tier}`,
    title: diary.tiers[tier].title,
    diary,
    tier,
    definition: diary.tiers[tier],
  })),
);

export function diaryTitle(key: string | null | undefined): DiaryTitle | null {
  return DIARY_TITLES.find((title) => title.key === key) ?? null;
}

export function claimedTierCounts(claimedKeys: readonly string[]): number[] {
  return DIARIES.map(
    (diary) => DIARY_TITLES.filter((title) => title.diary === diary && claimedKeys.includes(title.key)).length,
  );
}

function bestRatio(facts: DiaryFacts, exercise: string, reps: number): number {
  return facts.loadRatios
    .filter((lifted) => lifted.exercise === exercise && lifted.reps >= reps)
    .reduce((best, { ratio }) => Math.max(best, ratio), 0);
}

function skillLevels(facts: DiaryFacts): number[] {
  return Object.values(facts.skillXp).map(levelForXp);
}

function standingOf(goal: DiaryGoal, facts: DiaryFacts): { current: number; target: number } {
  switch (goal.kind) {
    case 'load_ratio':
      return { current: bestRatio(facts, goal.exercise, goal.reps), target: goal.ratio };
    case 'reps':
      return { current: facts.mostReps[goal.exercise] ?? 0, target: goal.reps };
    case 'hold':
      return { current: facts.longestHoldS[goal.exercise] ?? 0, target: goal.seconds };
    case 'distance':
      return { current: facts.longestDistanceM[goal.exercise] ?? 0, target: goal.metres };
    case 'count':
      return { current: facts.counts[goal.count], target: goal.target };
    case 'total_level':
      return { current: skillLevels(facts).reduce((total, level) => total + level, 0), target: goal.level };
    case 'every_skill': {
      const levels = skillLevels(facts);
      return { current: levels.filter((level) => level >= goal.level).length, target: Math.max(1, levels.length) };
    }
    case 'gear': {
      const target = ITEM_TIERS.indexOf(goal.tier);
      return { current: facts.gearTiers.some((tier) => ITEM_TIERS.indexOf(tier) >= target) ? 1 : 0, target: 1 };
    }
    case 'program_cycle':
      return { current: facts.programCycleWorkouts[goal.template] ?? 0, target: goal.workouts };
  }
}

export function diaryTaskProgress(task: DiaryTask, facts: DiaryFacts): DiaryTaskProgress {
  const { current, target } = standingOf(task.goal, facts);
  return { current, target, done: current >= target - FLOAT_TOLERANCE };
}

export function missingDiaryTasks(title: DiaryTitle, facts: DiaryFacts): DiaryTask[] {
  return title.definition.tasks.filter((task) => !diaryTaskProgress(task, facts).done);
}

export function claimableTitles(facts: DiaryFacts, claimedKeys: readonly string[]): DiaryTitle[] {
  return DIARY_TITLES.filter(
    (title) => !claimedKeys.includes(title.key) && missingDiaryTasks(title, facts).length === 0,
  );
}
