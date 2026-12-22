import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { deviceStorage } from '../../lib/platform/keyed-store.ts';
import { type WeeklyGoalStatus } from '../../lib/progress/weekly-goal-rules.ts';
import { weeklyGoalQuery } from '../../lib/query/queries.ts';
import { weeklyGoalCache } from '../../offline/weekly-goal-cache.ts';
import { savedGoalForToday } from './settled-layout-rules.ts';

interface KnownWeeklyGoal {
  status: WeeklyGoalStatus | null | undefined;
  settled: boolean;
}

export function useKnownWeeklyGoal(userId: string, today: string | null): KnownWeeklyGoal {
  const { data, isPending } = useQuery(weeklyGoalQuery);
  const [saved] = useState(() => weeklyGoalCache.read(deviceStorage(), userId));
  useEffect(() => {
    if (data) weeklyGoalCache.save(deviceStorage(), userId, data);
  }, [userId, data]);
  const status = data === undefined ? (savedGoalForToday(saved, today) ?? undefined) : data;
  return { status, settled: status !== undefined || !isPending };
}
