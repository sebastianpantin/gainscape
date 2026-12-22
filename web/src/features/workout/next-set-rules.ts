import { formatLoad } from '../../lib/format.ts';
import type { UnitPref } from '../../lib/profile/profile-rules.ts';
import { amrapBadgeOf } from '../../lib/programs/program-today-rules.ts';
import { currentSetId } from '../../lib/workout/current-set-rules.ts';
import type { DraftExercise, WorkoutDraft } from '../../offline/draft-format.ts';

export interface NextSet {
  target: string;
  exercise: string | null;
}

function targetOf(exercise: DraftExercise, setId: string, unit: UnitPref): string | null {
  if (exercise.modality === 'cardio') return exercise.sets.some((bout) => bout.id === setId) ? exercise.name : null;
  const loadText = (weightKg: number) =>
    exercise.loadType === 'bodyweight' || weightKg <= 0 ? null : formatLoad(weightKg, exercise.loadType, unit);
  if (exercise.modality === 'hold') {
    const hold = exercise.sets.find((set) => set.id === setId);
    if (hold === undefined) return null;
    const measured = exercise.measure === 'time' ? `${hold.durationS ?? 0} s` : `${hold.distanceM ?? 0} m`;
    return [loadText(hold.weightKg), measured].filter((text) => text !== null).join(' × ');
  }
  const set = exercise.sets.find((candidate) => candidate.id === setId);
  if (set === undefined) return null;
  const reps = amrapBadgeOf(set.prescription) ?? String(set.reps);
  const load = loadText(set.weightKg);
  return load === null ? `${reps} ${reps === '1' ? 'rep' : 'reps'}` : `${load} × ${reps}`;
}

export function nextSet(draft: WorkoutDraft, unit: UnitPref): NextSet | null {
  const setId = currentSetId(draft);
  if (setId === null) return null;
  for (const exercise of draft.exercises) {
    const target = targetOf(exercise, setId, unit);
    if (target !== null) return { target, exercise: exercise.modality === 'cardio' ? null : exercise.name };
  }
  return null;
}
