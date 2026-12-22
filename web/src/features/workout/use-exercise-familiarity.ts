import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { type ExerciseFamiliarity, exerciseFamiliarity } from '../../lib/exercises/exercise-familiarity-rules.ts';
import { programsQuery, weeklyExerciseSetsQuery } from '../../lib/query/queries.ts';

export function useExerciseFamiliarity(userId: string): ExerciseFamiliarity {
  const weeklySets = useQuery(weeklyExerciseSetsQuery(userId)).data?.loaded;
  const programs = useQuery(programsQuery(userId)).data?.loaded;
  return useMemo(() => exerciseFamiliarity(weeklySets, programs), [weeklySets, programs]);
}
