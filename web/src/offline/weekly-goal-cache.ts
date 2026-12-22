import { z } from 'zod';
import { type WeeklyGoalStatus } from '../lib/progress/weekly-goal-rules.ts';
import { userCache } from './cache-first.ts';

export const weeklyGoalCache = userCache<WeeklyGoalStatus>(
  'gainscape.weekly-goal.v1.',
  z.object({
    weekStart: z.string(),
    goal: z.number().nullable(),
    sessionsThisWeek: z.number(),
    streakWeeks: z.number(),
    nextGoal: z.object({ goal: z.number().nullable(), startsOn: z.string() }).nullable(),
  }),
);
