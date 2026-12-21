import { type CacheFirstLoad } from '../../offline/cache-first.ts';
import { loadStatCacheFirst } from '../../offline/stats-cache.ts';
import { deviceStorage } from '../platform/keyed-store.ts';
import { supabase } from '../platform/supabase.ts';
import { dayFromNumber, dayNumber } from '../ui/date-bucket-rules.ts';
import { RECAP_WEEK_METRIC, readLastSeenNumber, saveLastSeenNumber } from '../ui/last-seen-number-store.ts';
import { queryWeeklyRecap, type WeeklyRecap, weeklyRecapSchema } from './weekly-recap-rules.ts';

export function loadWeeklyRecapCacheFirst(
  userId: string,
  weekStart: string,
  signal: AbortSignal,
): Promise<CacheFirstLoad<WeeklyRecap>> {
  return loadStatCacheFirst(
    deviceStorage(),
    userId,
    { family: 'weekly-recap', entry: weekStart },
    weeklyRecapSchema,
    () => queryWeeklyRecap(supabase, weekStart, signal),
  );
}

export function seenRecapWeek(userId: string): string | null {
  const saved = readLastSeenNumber(deviceStorage(), userId, RECAP_WEEK_METRIC);
  return saved === null ? null : dayFromNumber(saved);
}

export function markRecapSeen(userId: string, weekStart: string): void {
  const seen = seenRecapWeek(userId);
  if (seen !== null && seen >= weekStart) return;
  saveLastSeenNumber(deviceStorage(), userId, RECAP_WEEK_METRIC, dayNumber(weekStart));
}
