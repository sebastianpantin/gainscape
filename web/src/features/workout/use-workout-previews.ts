import { useMemo } from 'react';
import { type EquippedGear, gearLoadoutOf } from '../../lib/collection/gear-rules.ts';
import { type Exercise } from '../../lib/exercises/catalog-rules.ts';
import type { UnitPref } from '../../lib/profile/profile-rules.ts';
import { type Standing } from '../../lib/progress/standing-rules.ts';
import { type SessionBaseline } from '../../lib/workout/session-baseline-rules.ts';
import { type DraftDays } from '../../offline/draft-days.ts';
import { type SetEditChange } from './draft-edit-commands.ts';
import { becomesRecord, type PreviewRecord } from './record-preview.ts';
import { type SetFeedback, setFeedback } from './set-feedback-rules.ts';
import { type DraftPreview, previewDraft, type PreviewContext, type SetPreview } from './xp-preview.ts';
import { levelsUpFrom, type TrackedSkill, trackedSkill } from './xp-tracker-rules.ts';

const NO_PREVIEW: DraftPreview = { previews: [], records: [], skillXp: [] };

function rememberingPreviewer(context: PreviewContext): (draft: DraftDays) => DraftPreview {
  const previewed = new WeakMap<DraftDays['exercises'], { secondDay: DraftDays['secondDay']; preview: DraftPreview }>();
  return (draft) => {
    const known = previewed.get(draft.exercises);
    if (known && known.secondDay === draft.secondDay) return known.preview;
    const preview = previewDraft(draft, context);
    previewed.set(draft.exercises, { secondDay: draft.secondDay, preview });
    return preview;
  };
}

function knownSkills(exercises: readonly Exercise[], standing: Standing | null) {
  const skills = [...(standing?.skills ?? [])].sort((a, b) => a.skill.sortOrder - b.skill.sortOrder);
  return {
    skillOrder: skills.map(({ skill }) => skill.key),
    standingXp: standing === null ? null : new Map(skills.map(({ skill, progress }) => [skill.key, progress.xp])),
    skillNames: new Map([
      ...exercises.flatMap((exercise) =>
        exercise.skillShares.map((share) => [share.skillKey, share.skillName] as const),
      ),
      ...skills.map(({ skill }) => [skill.key, skill.name] as const),
    ]),
  };
}

interface WorkoutPreviewsOptions {
  exercises: readonly Exercise[];
  draft: DraftDays | null;
  baseline: SessionBaseline | null;
  bodyweightKg: number | null;
  standing: Standing | null;
  wornGear: readonly EquippedGear[];
  unit: UnitPref;
}

interface SetChange extends SetEditChange {
  vibrate: boolean;
  sound: boolean;
}

export interface WorkoutPreviews {
  previews: SetPreview[][];
  records: (PreviewRecord | null)[][];
  trackedAfter: (setId: string | null) => TrackedSkill | null;
  feedbackFor: (change: SetChange) => SetFeedback;
}

export function useWorkoutPreviews({
  exercises,
  draft,
  baseline,
  bodyweightKg,
  standing,
  wornGear,
  unit,
}: WorkoutPreviewsOptions): WorkoutPreviews {
  const strength = baseline?.strength ?? null;
  const recordBaseline = baseline?.records ?? null;
  const known = useMemo(() => knownSkills(exercises, standing), [exercises, standing]);
  const previewOf = useMemo(() => {
    const customIds = new Set(exercises.filter((exercise) => exercise.custom).map((exercise) => exercise.id));
    const isBuiltIn = (exerciseId: string) => !customIds.has(exerciseId);
    const sharesById = new Map(exercises.map((exercise) => [exercise.id, exercise.skillShares]));
    const sharesOf = (exerciseId: string) => sharesById.get(exerciseId) ?? [];
    return rememberingPreviewer({
      isBuiltIn,
      strength,
      bodyweightKg,
      recordBaseline,
      sharesOf,
      skillOrder: known.skillOrder,
      gearLoadout: gearLoadoutOf(wornGear),
    });
  }, [exercises, strength, bodyweightKg, recordBaseline, known.skillOrder, wornGear]);
  const { previews, records, skillXp } = useMemo(
    () => (draft === null ? NO_PREVIEW : previewOf(draft)),
    [draft, previewOf],
  );

  const trackedIn = (days: DraftDays, preview: DraftPreview, setId: string | null) =>
    trackedSkill({
      exercises: days.exercises,
      skillXp: preview.skillXp,
      standingXp: known.standingXp,
      skillNames: known.skillNames,
      lastSetId: setId,
    });
  const trackedAfter = (setId: string | null) =>
    draft === null ? null : trackedIn(draft, { previews, records, skillXp }, setId);

  const levelUpBetween = (previous: DraftDays, next: DraftDays, setId: string) => {
    const tracked = trackedIn(next, previewOf(next), setId);
    const before = { exercises: previous.exercises, skillXp: previewOf(previous).skillXp };
    return tracked !== null && levelsUpFrom(before, tracked) ? `${tracked.skillName} level ${tracked.level}` : null;
  };

  const feedbackFor = ({ previous, next, setId, place, vibrate, sound }: SetChange) => {
    const { exerciseIndex, setIndex } = place;
    const previewAfter = () => previewOf(next);
    return setFeedback({
      label: place.label,
      wasDone: previous.exercises[exerciseIndex]?.sets[setIndex]?.done ?? false,
      isDone: next.exercises[exerciseIndex]?.sets[setIndex]?.done ?? false,
      preview: () => previewAfter().previews[exerciseIndex][setIndex],
      record: () => previewAfter().records[exerciseIndex][setIndex],
      becameRecord: () =>
        becomesRecord(previewOf(previous).records, previous.exercises, previewAfter().records, next.exercises, setId),
      levelUp: () => levelUpBetween(previous, next, setId),
      vibrate,
      sound,
      unit,
    });
  };

  return { previews, records, trackedAfter, feedbackFor };
}
