import { withFriendlyRateLimit } from '../platform/rate-limit.ts';
import { supabase } from '../platform/supabase.ts';
import { type WeeklyGoalStatus, queryWeeklyGoalWeeks, weeklyGoalStatus } from './weekly-goal-rules.ts';

export async function fetchWeeklyGoalStatus(signal: AbortSignal): Promise<WeeklyGoalStatus | null> {
  return weeklyGoalStatus(await queryWeeklyGoalWeeks(supabase, signal));
}

export async function setWeeklyGoal(goal: number | null): Promise<void> {
  const { error } = await supabase.rpc('set_weekly_session_goal', { goal });
  if (error) throw withFriendlyRateLimit(error);
}
