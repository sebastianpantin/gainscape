import { MS_PER_DAY } from '@domain/math.ts';

const ISO_DATE_LENGTH = 10;
const ISO_MONTH_LENGTH = 7;
const DAYS_IN_WEEK = 7;

function dayFormat(timeZone: string): Intl.DateTimeFormat {
  const options = { year: 'numeric', month: 'numeric', day: 'numeric' } as const;
  try {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone });
  } catch {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
  }
}

function mondayOnOrBefore(utcMidnight: number): string {
  const daysSinceMonday = (new Date(utcMidnight).getUTCDay() + 6) % 7;
  return new Date(utcMidnight - daysSinceMonday * MS_PER_DAY).toISOString().slice(0, ISO_DATE_LENGTH);
}

export function localDateIn(timeZone: string, now: number): string {
  const parts = Object.fromEntries(
    dayFormat(timeZone)
      .formatToParts(now)
      .map(({ type, value }) => [type, value]),
  );
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)))
    .toISOString()
    .slice(0, ISO_DATE_LENGTH);
}

export function newestDate(dates: readonly string[]): string | null {
  return dates.reduce<string | null>((newest, date) => (newest === null || date > newest ? date : newest), null);
}

export function deviceLocalDate(now: Date): string {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, ISO_DATE_LENGTH);
}

export function weekStartIn(timeZone: string, now: number): string {
  return weekKey(localDateIn(timeZone, now));
}

export function dayNumber(localDate: string): number {
  return Date.parse(`${localDate}T00:00:00Z`) / MS_PER_DAY;
}

export function daysBetween(earlier: string, later: string): number {
  return dayNumber(later) - dayNumber(earlier);
}

export function dayFromNumber(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, ISO_DATE_LENGTH);
}

export function shiftDays(localDate: string, delta: number): string {
  return dayFromNumber(dayNumber(localDate) + delta);
}

export function shiftWeek(weekStart: string, delta: number): string {
  return shiftDays(weekStart, delta * DAYS_IN_WEEK);
}

export function weekKey(localDate: string): string {
  return mondayOnOrBefore(Date.parse(`${localDate}T00:00:00Z`));
}

export function monthKey(localDate: string): string {
  return localDate.slice(0, ISO_MONTH_LENGTH);
}

function monthStartUtc(month: string, monthsLater = 0): Date {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + monthsLater, 1));
}

export function shiftMonth(month: string, delta: number): string {
  return monthStartUtc(month, delta).toISOString().slice(0, ISO_MONTH_LENGTH);
}

export function daysInMonth(month: string): number {
  return new Date(monthStartUtc(month, 1).getTime() - MS_PER_DAY).getUTCDate();
}

export function monthTitle(month: string): string {
  return monthStartUtc(month).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function weekTitle(weekStart: string): string {
  const day = (localDate: string, options: Intl.DateTimeFormatOptions) =>
    new Date(`${localDate}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
  const sunday = shiftDays(weekStart, DAYS_IN_WEEK - 1);
  return `${day(weekStart, { day: 'numeric', month: 'short' })} to ${day(sunday, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export function isCalendarDate(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, ISO_DATE_LENGTH) === text;
}
