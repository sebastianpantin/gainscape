import { type WeeklyGoalStatus } from '../../lib/progress/weekly-goal-rules.ts';
import { weekKey } from '../../lib/ui/date-bucket-rules.ts';

export const LONGEST_LAYOUT_WAIT_MS = 3_000;
export const SECTIONS_THROUGH_WEEK = 2;

export function settledSectionCount(settled: readonly boolean[]): number {
  const firstPending = settled.indexOf(false);
  return firstPending === -1 ? settled.length : firstPending;
}

export function savedGoalForToday(saved: WeeklyGoalStatus | null, today: string | null): WeeklyGoalStatus | null {
  if (saved === null || today === null) return null;
  const weekStart = weekKey(today);
  if (saved.weekStart === weekStart) return saved;
  const stayedOff = saved.goal === null && saved.nextGoal === null;
  return stayedOff ? { ...saved, weekStart, sessionsThisWeek: 0 } : null;
}
