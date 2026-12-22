import { ITEM_TIERS } from '@domain/crafting.ts';
import {
  claimableTitles,
  DIARY_TITLES,
  type DiaryFacts,
  type DiaryTaskProgress,
  diaryTaskProgress,
  type DiaryTitle,
} from '@domain/diaries.ts';
import { DIARIES, DIARY_COUNTS, type DiaryGoal, type DiaryTask, type DiaryTier } from '@domain/diary-catalog.ts';
import { roundTo } from '@domain/math.ts';
import { z } from 'zod';
import { formatCount, formatXp } from '../format.ts';
import type { InvokeOutcome } from '../platform/function-client-rules.ts';
import { RATE_LIMITED_CODE, retryAfterSeconds, tryAgainIn } from '../platform/rate-limit.ts';
import { columnsOf } from '../rows.ts';

export const diaryClaimRowSchema = z.object({ title_key: z.string() });

export const DIARY_CLAIM_COLUMNS = columnsOf(diaryClaimRowSchema);

const numberByKey = z.record(z.string(), z.number());

export const diaryFactsSchema: z.ZodType<DiaryFacts> = z.object({
  bodyweightKnown: z.boolean(),
  loadRatios: z.array(z.object({ exercise: z.string(), reps: z.number(), ratio: z.number() })),
  mostReps: numberByKey,
  longestHoldS: numberByKey,
  longestDistanceM: numberByKey,
  counts: z.record(z.enum(DIARY_COUNTS), z.number()),
  skillXp: numberByKey,
  gearTiers: z.array(z.enum(ITEM_TIERS)),
  programCycleWorkouts: numberByKey,
});

export const DIARY_TIER_LABELS: Record<DiaryTier, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  elite: 'Elite',
};

export type TitleStatus = 'open' | 'claimable' | 'claimed';

export interface TaskLine {
  text: string;
  done: boolean;
  progress: { text: string; fraction: number } | null;
}

export interface TierCard {
  key: string;
  title: string;
  tierLabel: string;
  status: TitleStatus;
  worn: boolean;
  unfolded: boolean;
  summary: string;
  tasks: TaskLine[];
}

export interface DiaryPage {
  key: string;
  name: string;
  description: string;
  claimedText: string;
  tiers: TierCard[];
}

const METRES_PER_KM = 1_000;

function roundedDown(value: number, decimals: number): string {
  const scale = 10 ** decimals;
  return String(Math.floor(value * scale + 1e-6) / scale);
}

function progressText(goal: DiaryGoal, { current, target }: DiaryTaskProgress): string {
  switch (goal.kind) {
    case 'load_ratio':
      return `${roundedDown(current, 2)} / ${target}× bodyweight`;
    case 'reps':
      return `${current} / ${target} reps`;
    case 'hold':
      return `${current} / ${target} seconds`;
    case 'distance':
      return `${roundedDown(current / METRES_PER_KM, 1)} / ${roundTo(1, target / METRES_PER_KM)} km`;
    case 'every_skill':
      return `${current} / ${target} skills`;
    case 'program_cycle':
      return `${current} / ${target} workouts`;
    default:
      return `${formatXp(current)} / ${formatXp(target)}`;
  }
}

function taskLine(task: DiaryTask, facts: DiaryFacts, claimed: boolean): TaskLine {
  const progress = diaryTaskProgress(task, facts);
  if (claimed || progress.done) return { text: task.text, done: true, progress: null };
  if (task.goal.kind !== 'load_ratio' && progress.target === 1) return { text: task.text, done: false, progress: null };
  return {
    text: task.text,
    done: false,
    progress: { text: progressText(task.goal, progress), fraction: progress.current / progress.target },
  };
}

function statusOf(claimed: boolean, tasks: readonly TaskLine[]): TitleStatus {
  if (claimed) return 'claimed';
  return tasks.every((task) => task.done) ? 'claimable' : 'open';
}

function summaryOf(title: DiaryTitle, status: TitleStatus, worn: boolean, tasks: readonly TaskLine[]): string {
  const tier = DIARY_TIER_LABELS[title.tier];
  if (worn) return `${tier}: wearing`;
  if (status === 'claimed') return `${tier}: claimed`;
  if (status === 'claimable') return `${tier}: ready to claim`;
  return `${tier}: ${tasks.filter((task) => task.done).length} of ${tasks.length} done`;
}

function tierCard(
  title: DiaryTitle,
  facts: DiaryFacts,
  claimedKeys: readonly string[],
  wornKey: string | null,
): TierCard {
  const claimed = claimedKeys.includes(title.key);
  const tasks = title.definition.tasks.map((task) => taskLine(task, facts, claimed));
  const status = statusOf(claimed, tasks);
  const worn = claimed && title.key === wornKey;
  return {
    key: title.key,
    title: title.title,
    tierLabel: DIARY_TIER_LABELS[title.tier],
    status,
    worn,
    unfolded: status === 'claimable',
    summary: summaryOf(title, status, worn, tasks),
    tasks,
  };
}

export function diaryPages(facts: DiaryFacts, claimedKeys: readonly string[], wornKey: string | null): DiaryPage[] {
  return DIARIES.map((diary) => {
    const cards = DIARY_TITLES.filter((title) => title.diary === diary).map((title) =>
      tierCard(title, facts, claimedKeys, wornKey),
    );
    const next = cards.find((card) => card.status === 'open');
    return {
      key: diary.key,
      name: diary.name,
      description: diary.description,
      claimedText: `${cards.filter((card) => card.status === 'claimed').length} of ${cards.length} titles`,
      tiers: cards.map((card) => (card === next ? { ...card, unfolded: true } : card)),
    };
  });
}

export function claimableCountText(
  facts: DiaryFacts | undefined,
  claimedKeys: readonly string[] | undefined,
): string | null {
  if (facts === undefined || claimedKeys === undefined) return null;
  const { length } = claimableTitles(facts, claimedKeys);
  return length === 0 ? null : `${formatCount(length, 'title')} to claim`;
}

export function claimTitleProblemText(outcome: Exclude<InvokeOutcome<unknown>, { kind: 'ok' }>): string {
  switch (outcome.kind) {
    case 'needs_sign_in':
      return 'Your sign-in expired. Sign in again to claim this title.';
    case 'wrong_account':
      return 'You are signed in as someone else in another tab. Reload the app.';
    case 'retryable':
      return "Couldn't reach the server. Check your connection and try again.";
    case 'http_error':
      switch (outcome.code) {
        case 'title_not_found':
          return 'This title is no longer available.';
        case 'diary_tasks_not_done':
          return "Some of this tier's tasks are no longer done. The list is up to date now.";
        case RATE_LIMITED_CODE:
          return `Too many titles claimed. ${tryAgainIn(retryAfterSeconds(outcome.details))}`;
        default:
          return "Couldn't claim the title. Try again.";
      }
  }
}
