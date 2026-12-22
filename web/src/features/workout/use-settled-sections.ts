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
import { LONGEST_LAYOUT_WAIT_MS, settledSectionCount } from './settled-layout-rules.ts';

interface SettledSectionsInput {
  userId: string;
  today: string | null;
  trainedDates: readonly string[] | undefined;
  trainedDatesFailed: boolean;
  weeklyGoalSettled: boolean;
  program: ActiveProgram;
  programLoadStatus: ProgramLoadStatus;
}

function useWaitedLongEnough(): boolean {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), LONGEST_LAYOUT_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  return waited;
}

const TEXT_FONTS = ['1em "Silkscreen"', '1em "IBM Plex Mono"'];

function useFontsSettled(): boolean {
  const [settled, setSettled] = useState(() => TEXT_FONTS.every((font) => document.fonts.check(font)));
  useEffect(() => {
    if (settled) return;
    let active = true;
    void Promise.allSettled(TEXT_FONTS.map((font) => document.fonts.load(font))).then(() => active && setSettled(true));
    return () => {
      active = false;
    };
  }, [settled]);
  return settled;
}

export function useSettledSections({
  userId,
  today,
  trainedDates,
  trainedDatesFailed,
  weeklyGoalSettled,
  program,
  programLoadStatus,
}: SettledSectionsInput): number {
  const waited = useWaitedLongEnough();
  const fontsSettled = useFontsSettled();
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
  const highlightsSettled = !recordsPending && !exercisesPending && !dropPending && !(lapsed && olderWorkoutPending);
  const sectionsSettled = settledSectionCount(
    [
      fontsSettled && programSettled,
      todaySettled && weeklyGoalSettled,
      trainedDatesSettled,
      !programsPending,
      !standingPending,
      !questsPending,
      trainedDatesSettled && highlightsSettled,
      !liftGoalsPending,
    ].map((settled) => settled || waited),
  );

  const [shown, setShown] = useState(0);
  const sectionsShown = Math.max(shown, sectionsSettled);
  if (sectionsShown !== shown) setShown(sectionsShown);
  return sectionsShown;
}
