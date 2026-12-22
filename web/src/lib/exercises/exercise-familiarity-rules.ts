import { type WeeklyExerciseSetRow } from '../stats/volume-history-rules.ts';

export interface ExerciseFamiliarity {
  loggedSets: ReadonlyMap<string, number>;
  inPrograms: ReadonlySet<string>;
}

interface PlannedDays {
  days: readonly { exercises: readonly { exerciseId: string }[] }[];
}

export const NO_FAMILIARITY: ExerciseFamiliarity = { loggedSets: new Map(), inPrograms: new Set() };

export function exerciseFamiliarity(
  weeklySets: readonly WeeklyExerciseSetRow[] = [],
  programs: readonly PlannedDays[] = [],
): ExerciseFamiliarity {
  const loggedSets = new Map<string, number>();
  for (const { exercise_id: id, sets } of weeklySets) loggedSets.set(id, (loggedSets.get(id) ?? 0) + sets);
  const planned = programs.flatMap(({ days }) =>
    days.flatMap(({ exercises }) => exercises.map((exercise) => exercise.exerciseId)),
  );
  return { loggedSets, inPrograms: new Set(planned) };
}

export function compareFamiliarity(
  { loggedSets, inPrograms }: ExerciseFamiliarity,
  leftId: string,
  rightId: string,
): number {
  return (
    (loggedSets.get(rightId) ?? 0) - (loggedSets.get(leftId) ?? 0) ||
    Number(inPrograms.has(rightId)) - Number(inPrograms.has(leftId))
  );
}
