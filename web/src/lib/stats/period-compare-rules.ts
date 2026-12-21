import { formatXp } from '../format.ts';
import { type UnitPref } from '../profile/profile-rules.ts';
import { kgToUnit } from '../units.ts';
import { monthKey, monthTitle, shiftMonth } from '../ui/date-bucket-rules.ts';
import { type TrainingSession } from './training-days-rules.ts';

export interface PeriodTotals {
  workouts: number;
  volumeKg: number;
  prs: number;
  xp: number;
}

interface CompareRow {
  label: string;
  current: string;
  previous: string;
  change: string;
}

export interface PeriodCompare {
  currentTitle: string;
  previousTitle: string;
  rows: CompareRow[];
}

export function sessionTotals(sessions: readonly TrainingSession[]): PeriodTotals {
  return sessions.reduce(
    (totals, session) => ({
      workouts: totals.workouts + 1,
      volumeKg: totals.volumeKg + session.volumeKg,
      prs: totals.prs + session.prCount,
      xp: totals.xp + session.xp,
    }),
    { workouts: 0, volumeKg: 0, prs: 0, xp: 0 },
  );
}

export function monthTotals(month: string, sessions: readonly TrainingSession[]): PeriodTotals {
  return sessionTotals(sessions.filter((session) => monthKey(session.localDate) === month));
}

function changeText(difference: number, suffix: string): string {
  if (difference === 0) return 'No change';
  return `${difference > 0 ? '+' : '−'}${formatXp(Math.abs(difference))}${suffix}`;
}

function compareRow(label: string, current: number, previous: number, suffix = ''): CompareRow {
  return {
    label,
    current: `${formatXp(current)}${suffix}`,
    previous: `${formatXp(previous)}${suffix}`,
    change: changeText(current - previous, suffix),
  };
}

export function totalsCompareRows(current: PeriodTotals, previous: PeriodTotals, unit: UnitPref): CompareRow[] {
  const shownVolume = (totals: PeriodTotals) => Math.round(kgToUnit(totals.volumeKg, unit));
  return [
    compareRow('Workouts', current.workouts, previous.workouts),
    compareRow('Volume', shownVolume(current), shownVolume(previous), ` ${unit}`),
    compareRow('PRs', current.prs, previous.prs),
    compareRow('XP', current.xp, previous.xp),
  ];
}

export function monthCompare(month: string, sessions: readonly TrainingSession[], unit: UnitPref): PeriodCompare {
  const previousMonth = shiftMonth(month, -1);
  return {
    currentTitle: monthTitle(month),
    previousTitle: monthTitle(previousMonth),
    rows: totalsCompareRows(monthTotals(month, sessions), monthTotals(previousMonth, sessions), unit),
  };
}
