import { countsBodyweight } from '@domain/types.ts';
import { formatXp } from '../../lib/format.ts';
import { sessionVolumeKg } from '../../lib/history/history-overview-rules.ts';
import { type UnitPref } from '../../lib/profile/profile-rules.ts';
import { kgToUnit } from '../../lib/units.ts';
import { type DraftExercise } from '../../offline/draft-format.ts';
import { type FinishStatus } from '../../offline/finish-retries.ts';
import { donePreviewTotal, type SetPreview } from './xp-preview.ts';

type SavingStage = 'lifting' | 'racked' | 'plain';

interface SavingFacts {
  leftAtStartMs: number;
  offlineAtStart: boolean;
  problemSeen: boolean;
  holding: boolean;
  status: FinishStatus;
}

export function finishProblemSeen(status: FinishStatus): boolean {
  if (status.kind === 'syncing') return status.lastProblem !== null;
  return status.kind !== 'idle';
}

export function savingStage({ leftAtStartMs, offlineAtStart, problemSeen, holding, status }: SavingFacts): SavingStage {
  if (leftAtStartMs <= 0 || offlineAtStart || problemSeen) return 'plain';
  if (holding) return 'lifting';
  return status.kind === 'syncing' && status.attempt === 0 && status.lastProblem === null ? 'racked' : 'plain';
}

const PRESSES = [
  { from: 0.12, to: 0.18 },
  { from: 0.36, to: 0.42 },
  { from: 0.66, to: 0.74 },
] as const;

export function tallyShare(elapsedShare: number): number {
  const pressed = PRESSES.reduce(
    (sum, { from, to }) => sum + Math.min(1, Math.max(0, (elapsedShare - from) / (to - from))),
    0,
  );
  return pressed / PRESSES.length;
}

export interface WorkoutTally {
  sets: number;
  volumeKg: number;
  xp: number;
}

function loadKg(weightKg: number, withBodyweight: boolean, bodyweightKg: number | null): number | null {
  if (!withBodyweight) return weightKg;
  return bodyweightKg === null ? null : bodyweightKg + weightKg;
}

export function workoutTally(
  exercises: readonly DraftExercise[],
  previews: readonly (readonly SetPreview[])[],
  bodyweightKg: number | null,
): WorkoutTally {
  const lifted = exercises.flatMap((exercise) =>
    exercise.modality === 'lift'
      ? exercise.sets
          .filter((set) => set.done)
          .map((set, position) => ({
            exerciseName: exercise.name,
            position,
            effectiveLoadKg: loadKg(set.weightKg, countsBodyweight(exercise.loadType), bodyweightKg),
            reps: set.reps,
            isWarmup: set.isWarmup,
          }))
      : [],
  );
  return {
    sets: exercises.reduce((count, exercise) => count + exercise.sets.filter((set) => set.done).length, 0),
    volumeKg: sessionVolumeKg(lifted),
    xp: donePreviewTotal(previews, exercises),
  };
}

interface TallyStat {
  label: string;
  shown: string;
  final: string;
}

export function tallyStats({ sets, volumeKg, xp }: WorkoutTally, share: number, unit: UnitPref): TallyStat[] {
  const volume = kgToUnit(volumeKg, unit);
  const stat = (label: string, total: number, text: (value: number) => string): TallyStat[] =>
    Math.round(total) > 0 ? [{ label, shown: text(Math.round(total * share)), final: text(Math.round(total)) }] : [];
  return [
    ...stat('Sets', sets, formatXp),
    ...stat('Volume', volume, (value) => `${formatXp(value)} ${unit}`),
    ...stat('XP', xp, (value) => `~${formatXp(value)}`),
  ];
}
