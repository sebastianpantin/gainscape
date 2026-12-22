import type { DiaryFacts } from '@domain/diaries.ts';
import { type CacheFirstLoad, isDeviceOffline, loadCacheFirstWhenOffline } from '../../offline/cache-first.ts';
import { diaryClaimsCache, diaryFactsCache } from '../../offline/diaries-cache.ts';
import { REQUEST_TIMEOUT_MS } from '../platform/auth-restore.ts';
import { invokeAsOwner } from '../platform/function-client.ts';
import type { InvokeOutcome } from '../platform/function-client-rules.ts';
import { deviceStorage } from '../platform/keyed-store.ts';
import { supabase } from '../platform/supabase.ts';
import { parsedRow, parsedRows } from '../rows.ts';
import { DIARY_CLAIM_COLUMNS, diaryClaimRowSchema, diaryFactsSchema } from './diary-rules.ts';

async function fetchDiaryClaims(userId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('diary_claims')
    .select(DIARY_CLAIM_COLUMNS)
    .eq('user_id', userId)
    .order('claimed_at');
  if (error) throw error;
  const claimed = parsedRows(diaryClaimRowSchema, data).map((row) => row.title_key);
  diaryClaimsCache.save(deviceStorage(), userId, claimed);
  return claimed;
}

async function fetchDiaryFacts(userId: string): Promise<DiaryFacts> {
  const { data, error } = await supabase.rpc('diary_facts');
  if (error) throw error;
  const facts = parsedRow(diaryFactsSchema, data);
  diaryFactsCache.save(deviceStorage(), userId, facts);
  return facts;
}

export function loadDiaryClaimsCacheFirst(userId: string): Promise<CacheFirstLoad<string[]>> {
  return loadCacheFirstWhenOffline(
    isDeviceOffline,
    () => diaryClaimsCache.read(deviceStorage(), userId),
    () => fetchDiaryClaims(userId),
  );
}

export function loadDiaryFactsCacheFirst(userId: string): Promise<CacheFirstLoad<DiaryFacts>> {
  return loadCacheFirstWhenOffline(
    isDeviceOffline,
    () => diaryFactsCache.read(deviceStorage(), userId),
    () => fetchDiaryFacts(userId),
  );
}

export function claimTitle(userId: string, titleKey: string): Promise<InvokeOutcome<unknown>> {
  return invokeAsOwner(userId, 'claim-title', { titleKey }, REQUEST_TIMEOUT_MS);
}
