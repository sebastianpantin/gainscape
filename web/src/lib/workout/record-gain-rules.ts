import type { PersonalRecordSummary } from '@domain/types.ts';

function gainFraction(current: number | null, previous: number | null): number {
  return current === null || previous === null || previous <= 0 ? 0 : current / previous - 1;
}

type CardioGain = Extract<PersonalRecordSummary, { kind: 'cardio' }>['records'][number];

export function cardioGainFraction({ kind, value, previous }: CardioGain): number {
  return kind === 'pace' ? gainFraction(previous, value) : gainFraction(value, previous);
}

export function relativeRecordGain(record: PersonalRecordSummary, totalLoadKg: number | null = null): number {
  if (record.kind === 'cardio') return Math.max(0, ...record.records.map(cardioGainFraction));
  if (record.kind === 'bodyweight_reps') return gainFraction(record.reps, record.previousReps);
  if (record.loadKg === null || record.previousLoadKg === null) return 0;
  const total = totalLoadKg ?? record.loadKg;
  return gainFraction(total, total - record.loadKg + record.previousLoadKg);
}
