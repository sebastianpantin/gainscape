import { claimedTierCounts } from '@domain/index.ts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { type Scene, sceneFor, type SceneInput } from '../../lib/progress/scene-rules.ts';
import { activeStreakWeeks } from '../../lib/progress/weekly-goal-rules.ts';
import { diaryClaimsQuery, questPointsQuery, recordTimelineQuery, weeklyGoalQuery } from '../../lib/query/queries.ts';

export function useRecordDates(userId: string): readonly string[] | undefined {
  const records = useInfiniteQuery(recordTimelineQuery(userId));
  return records.data?.pages[0]?.loaded.map((record) => record.local_date) ?? (records.isError ? [] : undefined);
}

export type SceneFacts = Pick<SceneInput, 'totalLevel' | 'skillLevels' | 'recordDates' | 'today' | 'hour'>;

export function useGymScene(userId: string, facts: SceneFacts | null): Scene | null {
  const questPoints = useQuery(questPointsQuery(userId)).data;
  const weeklyGoal = useQuery(weeklyGoalQuery).data;
  const claimedTitles = useQuery(diaryClaimsQuery(userId)).data?.loaded;
  if (facts === null) return null;
  return sceneFor({
    ...facts,
    questPoints: questPoints ?? 0,
    streakWeeks: activeStreakWeeks(weeklyGoal),
    diaryTiers: claimedTierCounts(claimedTitles ?? []),
  });
}
