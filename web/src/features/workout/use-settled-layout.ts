import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { type ActiveProgram, type ProgramLoadStatus } from '../../lib/programs/program-today-rules.ts';
import {
  exerciseListLoadQuery,
  lastWorkoutDateQuery,
  liftGoalsQuery,
  profileQuery,
  programsQuery,
  questsQuery,
  rarestDropQuery,
  recordTimelineQuery,
  standingQuery,
} from '../../lib/query/queries.ts';
import { latestTrainedDate } from './highlight-rules.ts';
import { LONGEST_LAYOUT_WAIT_MS, settledCardCount } from './settled-layout-rules.ts';

interface SettledLayoutInput {
  userId: string;
  today: string | null;
  trainedDates: readonly string[] | undefined;
  trainedDatesFailed: boolean;
  weeklyGoalSettled: boolean;
  program: ActiveProgram;
  programLoadStatus: ProgramLoadStatus;
}

interface SettledLayout {
  startShown: boolean;
  cardsShown: number;
}

function useWaitedLongEnough(): boolean {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), LONGEST_LAYOUT_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  return waited;
}

export function useSettledLayout({
  userId,
  today,
  trainedDates,
  trainedDatesFailed,
  weeklyGoalSettled,
  program,
  programLoadStatus,
}: SettledLayoutInput): SettledLayout {
  const waited = useWaitedLongEnough();
  const profilePending = useQuery(profileQuery(userId)).isPending;
  const exercisesPending = useQuery(exerciseListLoadQuery(userId)).isPending;
  const programsPending = useQuery(programsQuery(userId)).isPending;
  const standingPending = useQuery(standingQuery(userId)).isPending;
  const questsPending = useQuery(questsQuery(userId)).isPending;
  const recordsPending = useInfiniteQuery(recordTimelineQuery(userId)).isPending;
  const dropPending = useQuery(rarestDropQuery(userId)).isPending;
  const liftGoalsPending = useQuery(liftGoalsQuery(userId)).isPending;
  const lapsed = today !== null && trainedDates !== undefined && latestTrainedDate(trainedDates, today) === null;
  const olderWorkoutPending = useQuery({
    ...lastWorkoutDateQuery(userId, today ?? ''),
    enabled: lapsed,
  }).isPending;

  const todaySettled = today !== null || !profilePending;
  const trainedDatesSettled = trainedDates !== undefined || trainedDatesFailed || (todaySettled && today === null);
  const programSettled = programLoadStatus !== 'refreshing' && (program.kind !== 'ready' || !exercisesPending);
  const startSettled = waited || (todaySettled && weeklyGoalSettled && programSettled);
  const highlightsSettled = !recordsPending && !exercisesPending && !dropPending && !(lapsed && olderWorkoutPending);
  const cardsSettled = settledCardCount(
    [
      trainedDatesSettled,
      !programsPending,
      !standingPending,
      !questsPending,
      trainedDatesSettled && highlightsSettled,
      !liftGoalsPending,
    ].map((settled) => settled || waited),
  );

  const [shown, setShown] = useState<SettledLayout>({ startShown: false, cardsShown: 0 });
  const startShown = shown.startShown || startSettled;
  const cardsShown = startShown ? Math.max(shown.cardsShown, cardsSettled) : 0;
  if (startShown !== shown.startShown || cardsShown !== shown.cardsShown) setShown({ startShown, cardsShown });
  return { startShown, cardsShown };
}
