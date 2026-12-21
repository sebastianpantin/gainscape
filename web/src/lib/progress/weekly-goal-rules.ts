import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { parsedRows } from '../rows.ts';

export const WEEKLY_GOAL_CHOICES = ['off', '1', '2', '3', '4', '5', '6', '7'] as const;
type WeeklyGoalChoice = (typeof WEEKLY_GOAL_CHOICES)[number];

export const weeklyGoalWeekRowSchema = z.object({
  week_start: z.string(),
  goal: z.number().nullable(),
  sessions: z.number(),
  is_current: z.boolean(),
});

export type WeeklyGoalWeekRow = z.infer<typeof weeklyGoalWeekRowSchema>;

export interface PendingGoal {
  goal: number | null;
  startsOn: string;
}

export interface WeeklyGoalStatus {
  weekStart: string;
  goal: number | null;
  sessionsThisWeek: number;
  streakWeeks: number;
  nextGoal: PendingGoal | null;
}

function isMet(row: WeeklyGoalWeekRow): boolean {
  return row.goal !== null && row.sessions >= row.goal;
}

function metWeeksBefore(rows: readonly WeeklyGoalWeekRow[], end: number): number {
  let streak = 0;
  for (let index = end - 1; index >= 0 && isMet(rows[index]); index -= 1) streak += 1;
  return streak;
}

function streakAt(rows: readonly WeeklyGoalWeekRow[], index: number): number {
  return metWeeksBefore(rows, index) + (isMet(rows[index]) ? 1 : 0);
}

export function weeklyGoalStatus(rows: readonly WeeklyGoalWeekRow[]): WeeklyGoalStatus | null {
  const currentIndex = rows.findIndex((row) => row.is_current);
  if (currentIndex < 0) return null;
  const current = rows[currentIndex];
  const pending = rows[currentIndex + 1];
  return {
    weekStart: current.week_start,
    goal: current.goal,
    sessionsThisWeek: current.sessions,
    streakWeeks: streakAt(rows, currentIndex),
    nextGoal: pending && pending.goal !== current.goal ? { goal: pending.goal, startsOn: pending.week_start } : null,
  };
}

export const finishedGoalWeekSchema = z.object({
  goal: z.number(),
  sessions: z.number(),
  met: z.boolean(),
  streakWeeks: z.number(),
});

export type FinishedGoalWeek = z.infer<typeof finishedGoalWeekSchema>;

export function finishedGoalWeek(rows: readonly WeeklyGoalWeekRow[], weekStart: string): FinishedGoalWeek | null {
  const index = rows.findIndex((row) => row.week_start === weekStart);
  const row = rows[index];
  if (!row || row.goal === null) return null;
  return { goal: row.goal, sessions: row.sessions, met: isMet(row), streakWeeks: streakAt(rows, index) };
}

export async function queryWeeklyGoalWeeks(client: SupabaseClient, signal: AbortSignal): Promise<WeeklyGoalWeekRow[]> {
  const { data, error } = await client.rpc('weekly_goal_weeks').order('week_start').abortSignal(signal);
  if (error) throw error;
  return parsedRows(weeklyGoalWeekRowSchema, data);
}

export function activeStreakWeeks(status: WeeklyGoalStatus | null | undefined): number {
  return status?.goal != null ? status.streakWeeks : 0;
}

export function workoutWord(count: number): string {
  return count === 1 ? 'workout' : 'workouts';
}

export function weekProgressText(status: WeeklyGoalStatus): string {
  const goal = status.goal ?? 0;
  const progress = `${status.sessionsThisWeek} of ${goal} ${workoutWord(goal)} this week`;
  return status.sessionsThisWeek >= goal ? `Goal met: ${progress}` : progress;
}

export function streakText(weeks: number): string {
  return weeks === 0 ? 'No streak yet' : `${weeks} week streak`;
}

export function goalFromChoice(choice: WeeklyGoalChoice): number | null {
  return choice === 'off' ? null : Number(choice);
}

export function goalToChoice(goal: number | null): WeeklyGoalChoice {
  return goal === null ? 'off' : (String(goal) as WeeklyGoalChoice);
}

function mondayText(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

export function goalSettingHint(status: WeeklyGoalStatus | null): string {
  if (status?.goal == null) return 'Pick how many workouts a week to aim for. Weeks that hit it build a streak.';
  const keeps = `This week keeps its goal of ${status.goal}.`;
  if (!status.nextGoal) return `A change starts next Monday, so this week keeps its goal of ${status.goal}.`;
  const starts = mondayText(status.nextGoal.startsOn);
  return status.nextGoal.goal === null
    ? `Your goal turns off on ${starts}. ${keeps}`
    : `Your goal of ${status.nextGoal.goal} starts on ${starts}. ${keeps}`;
}
