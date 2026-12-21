import type { CardioRecordGain, PersonalRecordSummary } from '@domain/types.ts';
import type { Exercise } from '../exercises/catalog-rules.ts';
import { formatLoad } from '../format.ts';
import type { UnitPref } from '../profile/profile-rules.ts';
import { type DistanceUnit, distanceUnitFor, HOLD_DISTANCE_UNIT } from '../units.ts';
import { describeCardioGains, formatCardioRecord } from './cardio-rules.ts';
import { cardioGainFraction } from './record-gain-rules.ts';

interface DescribedRecord {
  headline: string;
  previous: string;
}

function recordDistanceUnit(exercise: Exercise | undefined, unit: UnitPref): DistanceUnit {
  if (exercise?.modality === 'cardio') return distanceUnitFor(unit, exercise.activity.paceUnit);
  if (exercise?.measure !== undefined) return HOLD_DISTANCE_UNIT;
  return distanceUnitFor(unit, 'per_km');
}

export interface RecordParts {
  exercise: string;
  value: string;
  previous: string;
}

function beatenText(previous: string | null): string {
  return previous === null ? 'first record' : `was ${previous}`;
}

const UNKNOWN_EXERCISE = 'Exercise';

function biggestCardioGain(gains: readonly CardioRecordGain[]): CardioRecordGain | undefined {
  return [...gains].sort((left, right) => cardioGainFraction(right) - cardioGainFraction(left))[0];
}

export function recordParts(
  record: PersonalRecordSummary,
  exercise: Exercise | undefined,
  unit: UnitPref,
): RecordParts {
  const name = exercise?.name ?? UNKNOWN_EXERCISE;
  if (record.kind === 'cardio') {
    const gain = biggestCardioGain(record.records);
    if (gain === undefined) return { exercise: name, value: '', previous: '' };
    const shown = (value: number) => formatCardioRecord(gain.kind, value, recordDistanceUnit(exercise, unit));
    return {
      exercise: name,
      value: shown(gain.value),
      previous: beatenText(gain.previous === null ? null : shown(gain.previous)),
    };
  }
  if (record.kind === 'bodyweight_reps') {
    return {
      exercise: name,
      value: `${record.reps} reps`,
      previous: beatenText(record.previousReps === null ? null : String(record.previousReps)),
    };
  }
  const loadType = exercise?.modality === 'lift' ? exercise.loadType : 'external';
  return {
    exercise: name,
    value: `${record.reps}RM ${formatLoad(record.loadKg!, loadType, unit)}`,
    previous: beatenText(record.previousLoadKg === null ? null : formatLoad(record.previousLoadKg, loadType, unit)),
  };
}

export function describeRecord(
  record: PersonalRecordSummary,
  exercise: Exercise | undefined,
  unit: UnitPref,
): DescribedRecord {
  if (record.kind === 'cardio') {
    const gains = describeCardioGains(record.records, recordDistanceUnit(exercise, unit));
    return { headline: `${exercise?.name ?? UNKNOWN_EXERCISE}:`, previous: gains };
  }
  const parts = recordParts(record, exercise, unit);
  return { headline: `${parts.exercise}: ${parts.value}`, previous: `(${parts.previous})` };
}
