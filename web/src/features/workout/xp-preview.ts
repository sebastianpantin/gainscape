import {
  type BalanceConfig,
  type CardioExerciseDef,
  type CardioSetInput,
  type Catalog,
  DEFAULT_BALANCE,
  effectiveLoadForNewSet,
  type ExerciseDef,
  FULL_SHARE_BASIS_POINTS,
  type GearLoadout,
  HOLD_BOUNDS,
  type HoldSetInput,
  type LiftExerciseDef,
  type LiftSetInput,
  NO_RECORDS,
  processSession,
  type RecordState,
  resolveEffort,
  type SetInput,
  type SetResult,
  type SkillDef,
  type StrengthState,
} from '@domain/index.ts';
import { type ActivityShare } from '../../lib/exercises/catalog-rules.ts';
import { isLoggableBout } from '../../lib/workout/cardio-rules.ts';
import { type RecordBaseline } from '../../lib/workout/session-baseline-rules.ts';
import { type PreviewRecord, recordOfResult, recordStateFrom } from './record-preview.ts';
import { type SkillXpPart } from './xp-tracker-rules.ts';
import { formatXp } from '../../lib/format.ts';
import type {
  CardioDraftExercise,
  CardioDraftSet,
  DraftExercise,
  DraftSet,
  HoldDraftExercise,
  HoldDraftSet,
  LiftDraftExercise,
} from '../../offline/draft-format.ts';
import { type DraftDay, type DraftDays, daysOf, exerciseDay, exerciseIndexesOf } from '../../offline/draft-days.ts';

export type PreviewBasis = 'logged' | 'estimated' | 'cold_start' | 'unrated' | 'warmup' | 'cardio_or_hold' | 'unknown';

export interface SetPreview {
  xp: number;
  basis: PreviewBasis;
  estimatedRirForXp: number | null;
}

const UNKNOWN_PREVIEW: SetPreview = Object.freeze({ xp: 0, basis: 'unknown', estimatedRirForXp: null });
const WARMUP_PREVIEW: SetPreview = Object.freeze({ xp: 0, basis: 'warmup', estimatedRirForXp: null });
const PREVIEW_SKILL_ID = 'preview';
const UNSPLIT_SHARES: readonly ActivityShare[] = [
  { skillKey: PREVIEW_SKILL_ID, shareBasisPoints: FULL_SHARE_BASIS_POINTS },
];
const NO_SKILL_XP: readonly SkillXpPart[] = Object.freeze([]);
const PREVIEW_SESSION_ID = 'preview';
const PREVIEW_STARTED_AT = '1970-01-01T00:00:00.000Z';
const REPS_MODEL_PLACEHOLDER_BODYWEIGHT_KG = 0;

interface PlacedSet {
  input: SetInput | null;
  done: boolean;
  warmup: boolean;
  unrated: boolean;
  hasPriorSession: boolean;
}

function hasValidEffort(set: DraftSet, cfg: BalanceConfig): boolean {
  try {
    resolveEffort(set.effort, cfg, 'lift');
    return true;
  } catch {
    return false;
  }
}

function previewLoadKg(
  set: Pick<DraftSet, 'weightKg'>,
  exercise: LiftExerciseDef,
  bodyweightKg: number | null,
): number | null {
  const knownBodyweightKg =
    exercise.loadType === 'bodyweight' ? (bodyweightKg ?? REPS_MODEL_PLACEHOLDER_BODYWEIGHT_KG) : bodyweightKg;
  try {
    return effectiveLoadForNewSet(set, exercise, knownBodyweightKg);
  } catch {
    return null;
  }
}

function previewInput(
  set: DraftSet,
  exercise: LiftExerciseDef,
  position: number,
  bodyweightKg: number | null,
  cfg: BalanceConfig,
): LiftSetInput | null {
  if (!Number.isInteger(set.reps) || set.reps < 1) return null;
  if (!Number.isFinite(set.weightKg) || set.weightKg < 0) return null;
  if (!hasValidEffort(set, cfg)) return null;
  const effectiveLoadKg = previewLoadKg(set, exercise, bodyweightKg);
  if (effectiveLoadKg === null) return null;
  return {
    id: set.id,
    exerciseId: exercise.id,
    position,
    weightKg: set.weightKg,
    reps: set.reps,
    isWarmup: set.isWarmup,
    effort: set.effort,
    recordedEffectiveLoadKg: effectiveLoadKg,
  };
}

function previewBout(bout: CardioDraftSet, exerciseId: string, position: number): CardioSetInput | null {
  if (!isLoggableBout(bout)) return null;
  const { id, durationS, distanceM, interval, effort } = bout;
  return { kind: 'cardio', id, exerciseId, position, durationS, distanceM, interval, effort };
}

function toSkillShares(shares: readonly ActivityShare[]) {
  return shares.map(({ skillKey, shareBasisPoints }) => ({ skillId: skillKey, shareBasisPoints }));
}

function liftDefinition(
  exercise: LiftDraftExercise | HoldDraftExercise,
  builtIn: boolean,
  knownShares: readonly ActivityShare[],
): LiftExerciseDef {
  const shareTotal = knownShares.reduce((sum, share) => sum + share.shareBasisPoints, 0);
  return {
    id: exercise.exerciseId,
    loadType: exercise.loadType,
    ...(exercise.modality === 'hold' ? { measure: exercise.measure } : {}),
    builtIn,
    shares: toSkillShares(shareTotal === FULL_SHARE_BASIS_POINTS ? knownShares : UNSPLIT_SHARES),
  };
}

function isWithin(value: number | null, bounds: { min: number; max: number }): boolean {
  return value !== null && Number.isFinite(value) && value >= bounds.min && value <= bounds.max;
}

function previewHold(
  set: HoldDraftSet,
  exercise: LiftExerciseDef,
  position: number,
  bodyweightKg: number | null,
  cfg: BalanceConfig,
): HoldSetInput | null {
  if (!Number.isFinite(set.weightKg) || set.weightKg < 0) return null;
  const measured =
    exercise.measure === 'time'
      ? isWithin(set.durationS, HOLD_BOUNDS.durationS)
      : isWithin(set.distanceM, HOLD_BOUNDS.distanceM);
  if (!measured) return null;
  try {
    resolveEffort(set.effort, cfg, 'hold');
  } catch {
    return null;
  }
  const effectiveLoadKg = previewLoadKg(set, exercise, bodyweightKg);
  if (effectiveLoadKg === null) return null;
  const { id, weightKg, durationS, distanceM, effort } = set;
  return {
    kind: 'hold',
    id,
    exerciseId: exercise.id,
    position,
    weightKg,
    durationS: exercise.measure === 'time' ? durationS : null,
    distanceM: exercise.measure === 'distance' ? distanceM : null,
    effort,
    recordedEffectiveLoadKg: effectiveLoadKg,
  };
}

function cardioDefinition({ exerciseId, activity }: CardioDraftExercise, builtIn: boolean): CardioExerciseDef {
  return {
    id: exerciseId,
    modality: 'cardio',
    builtIn,
    shares: toSkillShares(activity.shares),
    cardio: {
      paceUnit: activity.paceUnit,
      referencePaceSPerKm: activity.referencePaceSPerKm,
      maxEffort: activity.maxEffort,
      recordMinDistanceM: activity.recordMinDistanceM ?? null,
      tracksDistance: activity.tracksDistance,
    },
  };
}

function previewSkills(definitions: Iterable<ExerciseDef>, skillOrder: readonly string[]): SkillDef[] {
  const usedKeys = [...definitions].flatMap((definition) => definition.shares.map((share) => share.skillId));
  return [...new Set([...skillOrder, ...usedKeys])].map((key, sortOrder) => ({
    id: key,
    key,
    sortOrder,
    combatWeight: 0,
  }));
}

function placeCardio(exercise: CardioDraftExercise, firstPosition: number): PlacedSet[] {
  return exercise.sets.map((bout, index) => ({
    input: previewBout(bout, exercise.exerciseId, firstPosition + index),
    done: bout.done,
    warmup: false,
    unrated: false,
    hasPriorSession: false,
  }));
}

function placeSets(
  exercises: readonly DraftExercise[],
  liftDefinitionOf: (exercise: LiftDraftExercise | HoldDraftExercise) => LiftExerciseDef,
  strength: StrengthState | null,
  bodyweightKg: number | null,
  cfg: BalanceConfig,
): PlacedSet[][] {
  let position = 0;
  return exercises.map((exercise) => {
    const firstPosition = position;
    position += exercise.sets.length;
    if (exercise.modality === 'cardio') return placeCardio(exercise, firstPosition);
    const definition = liftDefinitionOf(exercise);
    if (exercise.modality === 'hold') {
      return exercise.sets.map((set, index): PlacedSet => ({
        input: previewHold(set, definition, firstPosition + index, bodyweightKg, cfg),
        done: set.done,
        warmup: false,
        unrated: false,
        hasPriorSession: false,
      }));
    }
    return exercise.sets.map((set, index): PlacedSet => ({
      input: previewInput(set, definition, firstPosition + index, bodyweightKg, cfg),
      done: set.done,
      warmup: set.isWarmup,
      unrated: set.effort === null,
      hasPriorSession: strength?.[exercise.exerciseId]?.hasPriorSession ?? false,
    }));
  });
}

function toPreview(result: SetResult, hasPriorSession: boolean): SetPreview {
  if (result.cardio !== null || result.set.kind === 'hold') {
    return { xp: result.xp, basis: 'cardio_or_hold', estimatedRirForXp: null };
  }
  const estimatedRirForXp = result.hasEstimatedRir ? result.rirForXp : null;
  if (result.rirSource === 'logged') return { xp: result.xp, basis: 'logged', estimatedRirForXp };
  if (result.rirSource === 'estimated') return { xp: result.xp, basis: 'estimated', estimatedRirForXp };
  return { xp: result.xp, basis: hasPriorSession ? 'unrated' : 'cold_start', estimatedRirForXp: null };
}

export interface PreviewContext {
  isBuiltIn: (exerciseId: string) => boolean;
  strength: StrengthState | null;
  bodyweightKg: number | null;
  recordBaseline: RecordBaseline | null;
  sharesOf?: (exerciseId: string) => readonly ActivityShare[];
  skillOrder?: readonly string[];
  gearLoadout?: GearLoadout;
  cfg?: BalanceConfig;
}

export interface DraftPreview {
  previews: SetPreview[][];
  records: (PreviewRecord | null)[][];
  skillXp: (readonly SkillXpPart[])[][];
}

function doneInputsOf(placed: readonly PlacedSet[][], exerciseIndexes: readonly number[]): SetInput[] {
  return exerciseIndexes.flatMap((index) =>
    placed[index].flatMap((entry) => (entry.done && entry.input ? [entry.input] : [])),
  );
}

function skillPartsOf(result: SetResult | undefined): readonly SkillXpPart[] {
  return (result?.skillXp ?? []).flatMap(({ skillId, xp }) =>
    skillId === PREVIEW_SKILL_ID ? [] : [{ skillKey: skillId, xp }],
  );
}

export function previewDraft(
  draft: DraftDays,
  {
    isBuiltIn,
    strength,
    bodyweightKg,
    recordBaseline,
    sharesOf = () => UNSPLIT_SHARES,
    skillOrder = [],
    gearLoadout = {},
    cfg = DEFAULT_BALANCE,
  }: PreviewContext,
): DraftPreview {
  const { exercises } = draft;
  const liftDefinitionOf = (exercise: LiftDraftExercise | HoldDraftExercise) =>
    liftDefinition(exercise, isBuiltIn(exercise.exerciseId), sharesOf(exercise.exerciseId));
  const definitions = new Map<string, ExerciseDef>(
    exercises.map((exercise) => [
      exercise.exerciseId,
      exercise.modality === 'cardio'
        ? cardioDefinition(exercise, isBuiltIn(exercise.exerciseId))
        : liftDefinitionOf(exercise),
    ]),
  );
  const catalog: Catalog = { skills: previewSkills(definitions.values(), skillOrder), exercises: definitions };
  const placed = placeSets(exercises, liftDefinitionOf, strength, bodyweightKg, cfg);
  const runSession = (inputs: SetInput[], records: RecordState = NO_RECORDS) => {
    const { nextState, outputs } = processSession(
      { skillXp: {}, bodyweightKg, records },
      { id: PREVIEW_SESSION_ID, startedAt: PREVIEW_STARTED_AT, sets: inputs, gearLoadout },
      cfg,
      { catalog, strength: strength ?? {} },
    );
    return { results: new Map(outputs.sets.map((result) => [result.set.id, result])), records: nextState.records };
  };

  const doneResults = new Map<string, SetResult>();
  const doneInputsByDay = new Map<DraftDay, SetInput[]>();
  let records = recordBaseline === null ? NO_RECORDS : recordStateFrom(recordBaseline);
  for (const day of daysOf(draft)) {
    const exerciseIndexes = exerciseIndexesOf(draft, day);
    const doneInputs = doneInputsOf(placed, exerciseIndexes);
    const done = runSession(doneInputs, records);
    done.results.forEach((result, setId) => doneResults.set(setId, result));
    records = done.records ?? NO_RECORDS;
    doneInputsByDay.set(day, doneInputs);
  }

  const previews = placed.map((sets, exerciseIndex) =>
    sets.map((entry) => {
      if (entry.warmup) return WARMUP_PREVIEW;
      if (entry.input === null || (strength === null && entry.unrated)) return UNKNOWN_PREVIEW;
      const result = entry.done
        ? doneResults.get(entry.input.id)
        : runSession([...(doneInputsByDay.get(exerciseDay(draft, exerciseIndex)) ?? []), entry.input]).results.get(
            entry.input.id,
          );
      return result ? toPreview(result, entry.hasPriorSession) : UNKNOWN_PREVIEW;
    }),
  );
  const previewRecords = placed.map((sets) =>
    sets.map((entry) =>
      recordBaseline !== null && entry.done && entry.input ? recordOfResult(doneResults.get(entry.input.id)) : null,
    ),
  );
  const skillXp = placed.map((sets, exerciseIndex) =>
    sets.map((entry, setIndex) =>
      entry.done && entry.input && previews[exerciseIndex][setIndex] !== UNKNOWN_PREVIEW
        ? skillPartsOf(doneResults.get(entry.input.id))
        : NO_SKILL_XP,
    ),
  );
  return { previews, records: previewRecords, skillXp };
}

export function previewXpLabel(preview: SetPreview): string {
  return preview.basis === 'unknown' ? '~?' : `~${formatXp(preview.xp)}`;
}

const RATED_NOTE = 'Effort counts toward 1RM estimate';

export function previewNote(preview: SetPreview): string {
  const estimate = preview.estimatedRirForXp === null ? null : `est. RIR ${preview.estimatedRirForXp}`;
  if (preview.basis === 'logged') return estimate === null ? RATED_NOTE : `${estimate} · ${RATED_NOTE}`;
  if (preview.basis === 'estimated' && estimate !== null) return estimate;
  if (preview.basis === 'cold_start') return 'first time';
  if (preview.basis === 'unrated') return 'unrated';
  if (preview.basis === 'warmup') return 'warm-up';
  return '';
}

export function donePreviewTotal(
  previews: readonly (readonly SetPreview[])[],
  exercises: readonly { sets: readonly { done: boolean }[] }[],
): number {
  return previews
    .flatMap((sets, exerciseIndex) => sets.filter((_, setIndex) => exercises[exerciseIndex].sets[setIndex].done))
    .reduce((sum, preview) => sum + preview.xp, 0);
}
