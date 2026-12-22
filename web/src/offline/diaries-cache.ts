import type { DiaryFacts } from '@domain/diaries.ts';
import { z } from 'zod';
import { diaryFactsSchema } from '../lib/diaries/diary-rules.ts';
import { userCache } from './cache-first.ts';

export const OFFLINE_DIARIES_NOTICE = 'Offline: using your saved diaries.';

export const diaryClaimsCache = userCache<string[]>('gainscape.diary-claims.v1.', z.array(z.string()));

export const diaryFactsCache = userCache<DiaryFacts>('gainscape.diary-facts.v1.', diaryFactsSchema);
