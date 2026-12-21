import type { LevelUp, PersonalRecordSummary } from '@domain/types.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { dropRank, ITEM_KINDS, ITEM_RARITIES } from '../collection/item-rules.ts';
import type { Exercise } from '../exercises/catalog-rules.ts';
import { formatCount } from '../format.ts';
import type { UnitPref } from '../profile/profile-rules.ts';
import {
  type FinishedGoalWeek,
  finishedGoalWeek,
  finishedGoalWeekSchema,
  queryWeeklyGoalWeeks,
  streakText,
} from '../progress/weekly-goal-rules.ts';
import { numericColumn, parsedRows } from '../rows.ts';
import { isCalendarDate, shiftWeek, weekKey } from '../ui/date-bucket-rules.ts';
import { describeRecord } from '../workout/record-text-rules.ts';
import { type PeriodCompare, sessionTotals, totalsCompareRows } from './period-compare-rules.ts';
import { personalRecordSchema } from './pr-timeline-rules.ts';
import { type TrainingSession, trainingSessionOf } from './training-days-rules.ts';

const recapDropSchema = z.object({ name: z.string(), rarity: z.enum(ITEM_RARITIES), kind: z.enum(ITEM_KINDS) });

type RecapDrop = z.infer<typeof recapDropSchema>;

const weeklyRecapSessionRowSchema = z.object({
  local_date: z.string(),
  history_only: z.boolean(),
  xp_by_skill: z.record(z.string(), z.number()),
  volume_kg: numericColumn,
  level_ups: z.array(z.object({ skill: z.string(), from: z.number(), to: z.number() })),
  prs: z.array(personalRecordSchema),
  record_loads: z.record(z.string(), numericColumn),
  drops: z.array(recapDropSchema),
});

export type WeeklyRecapSessionRow = z.infer<typeof weeklyRecapSessionRowSchema>;

export const weeklyRecapSchema = z.object({
  sessions: z.array(weeklyRecapSessionRowSchema),
  goal: finishedGoalWeekSchema.nullable(),
});

export type WeeklyRecap = z.infer<typeof weeklyRecapSchema>;

export function recapPath(week: string): string {
  return `/collection/stats/recap/${week}`;
}

export const LATEST_RECAP_PATH = recapPath('latest');

export function recapWeekFrom(asked: string | undefined, today: string): string {
  const thisWeek = weekKey(today);
  if (asked !== undefined && isCalendarDate(asked) && weekKey(asked) < thisWeek) return weekKey(asked);
  return shiftWeek(thisWeek, -1);
}

export function recapCardWeek(
  today: string | null,
  trainedDates: readonly string[] | undefined,
  seenWeek: string | null,
): string | null {
  if (today === null || trainedDates === undefined) return null;
  const lastWeek = shiftWeek(weekKey(today), -1);
  if (seenWeek !== null && seenWeek >= lastWeek) return null;
  return trainedDates.some((date) => weekKey(date) === lastWeek) ? lastWeek : null;
}

interface SkillXp {
  key: string;
  name: string;
  xp: number;
}

export interface WeeklyRecapView {
  workoutsText: string;
  goalText: string | null;
  xp: number;
  skills: SkillXp[];
  levelUps: string[];
  records: { count: number; best: string } | null;
  rarestDrop: RecapDrop | null;
  compare: PeriodCompare;
}

function trainingSession(row: WeeklyRecapSessionRow): TrainingSession {
  return trainingSessionOf({ ...row, pr_count: row.prs.length, drop_count: row.drops.length });
}

function skillXp(rows: readonly WeeklyRecapSessionRow[], skillNames: ReadonlyMap<string, string>): SkillXp[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.history_only) continue;
    for (const [skill, xp] of Object.entries(row.xp_by_skill)) totals.set(skill, (totals.get(skill) ?? 0) + xp);
  }
  return [...totals]
    .filter(([, xp]) => xp > 0)
    .map(([key, xp]) => ({ key, name: skillNames.get(key) ?? key, xp }))
    .sort((one, other) => other.xp - one.xp || one.name.localeCompare(other.name));
}

function levelUpTexts(levelUps: readonly LevelUp[], skillNames: ReadonlyMap<string, string>): string[] {
  const spans = new Map<string, { from: number; to: number }>();
  for (const { skill, from, to } of levelUps) {
    const span = spans.get(skill);
    spans.set(skill, { from: Math.min(span?.from ?? from, from), to: Math.max(span?.to ?? to, to) });
  }
  return [...spans].map(([skill, { from, to }]) => `${skillNames.get(skill) ?? skill} ${from} to ${to}`);
}

function gainFraction(current: number | null, previous: number | null): number {
  return current === null || previous === null || previous <= 0 ? 0 : current / previous - 1;
}

interface WeekRecord {
  record: PersonalRecordSummary;
  totalLoadKg: number | null;
}

function weekRecords(rows: readonly WeeklyRecapSessionRow[]): WeekRecord[] {
  return rows.flatMap((row) =>
    row.prs.map((record) => {
      const load = row.record_loads[record.setId];
      return { record, totalLoadKg: load === undefined ? null : Number(load) };
    }),
  );
}

function relativeGain({ record, totalLoadKg }: WeekRecord): number {
  if (record.kind === 'cardio') {
    return Math.max(
      0,
      ...record.records.map(({ kind, value, previous }) =>
        kind === 'pace' ? gainFraction(previous, value) : gainFraction(value, previous),
      ),
    );
  }
  if (record.kind === 'bodyweight_reps') return gainFraction(record.reps, record.previousReps);
  if (record.loadKg === null || record.previousLoadKg === null) return 0;
  const total = totalLoadKg ?? record.loadKg;
  return gainFraction(total, total - record.loadKg + record.previousLoadKg);
}

function recordHighlight(
  records: readonly WeekRecord[],
  exercisesById: ReadonlyMap<string, Exercise>,
  unit: UnitPref,
): WeeklyRecapView['records'] {
  const [first, ...others] = records;
  if (!first) return null;
  const best = others.reduce((top, record) => (relativeGain(record) > relativeGain(top) ? record : top), first).record;
  const { headline, previous } = describeRecord(best, exercisesById.get(best.exerciseId), unit);
  return { count: records.length, best: `${headline} ${previous}` };
}

function rarestDrop(drops: readonly RecapDrop[]): RecapDrop | null {
  return drops.reduce<RecapDrop | null>(
    (rarest, drop) => (rarest === null || dropRank(drop) > dropRank(rarest) ? drop : rarest),
    null,
  );
}

function goalText(goal: FinishedGoalWeek | null): string | null {
  if (goal === null) return null;
  const score = `${goal.sessions} of ${goal.goal}.`;
  const streak = streakText(goal.streakWeeks);
  if (goal.met) return `Goal met: ${score} ${streak}.`;
  return goal.streakWeeks > 0 ? `Goal missed: ${score} Your ${streak} ended.` : `Goal missed: ${score}`;
}

interface RecapSource {
  weekStart: string;
  recap: WeeklyRecap;
  skillNames: ReadonlyMap<string, string>;
  exercisesById: ReadonlyMap<string, Exercise>;
  unit: UnitPref;
}

export function weeklyRecapView({
  weekStart,
  recap,
  skillNames,
  exercisesById,
  unit,
}: RecapSource): WeeklyRecapView | null {
  const inWeek = (monday: string) => recap.sessions.filter((row) => weekKey(row.local_date) === monday);
  const rows = inWeek(weekStart);
  if (rows.length === 0) return null;
  const previousWeek = shiftWeek(weekStart, -1);
  const totals = sessionTotals(rows.map(trainingSession));
  return {
    workoutsText: formatCount(totals.workouts, 'workout'),
    goalText: goalText(recap.goal),
    xp: totals.xp,
    skills: skillXp(rows, skillNames),
    levelUps: levelUpTexts(
      rows.flatMap((row) => row.level_ups),
      skillNames,
    ),
    records: recordHighlight(weekRecords(rows), exercisesById, unit),
    rarestDrop: rarestDrop(rows.flatMap((row) => row.drops)),
    compare: {
      currentTitle: 'That week',
      previousTitle: 'Week before',
      rows: totalsCompareRows(totals, sessionTotals(inWeek(previousWeek).map(trainingSession)), unit),
    },
  };
}

export async function queryWeeklyRecap(
  client: SupabaseClient,
  weekStart: string,
  signal: AbortSignal,
): Promise<WeeklyRecap> {
  const [{ data, error }, goalWeeks] = await Promise.all([
    client.rpc('weekly_recap', { week_start: weekStart }).abortSignal(signal),
    queryWeeklyGoalWeeks(client, signal),
  ]);
  if (error) throw error;
  return { sessions: parsedRows(weeklyRecapSessionRowSchema, data), goal: finishedGoalWeek(goalWeeks, weekStart) };
}
