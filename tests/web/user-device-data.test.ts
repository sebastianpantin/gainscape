import type { SessionSummary } from '@domain/types.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHUNK_RELOAD_KEY } from '../../web/src/pwa/chunk-reload.ts';
import { FINISH_WINDOW_OVERRIDE_KEY } from '../../web/src/features/workout/workout-rules.ts';
import { saveCachedExercises } from '../../web/src/lib/exercises/catalog-cache.ts';
import { type Exercise } from '../../web/src/lib/exercises/catalog-rules.ts';
import { saveCachedExerciseNotes } from '../../web/src/lib/exercises/exercise-note-cache.ts';
import { saveLastSeenRelease } from '../../web/src/lib/platform/last-seen-release-store.ts';
import { saveLastSeenNumber } from '../../web/src/lib/ui/last-seen-number-store.ts';
import { saveOnboardingDone } from '../../web/src/lib/profile/onboarding-store.ts';
import { parsePlateSettings } from '../../web/src/lib/workout/plate-rules.ts';
import { savePlateSettings } from '../../web/src/lib/workout/plate-settings-store.ts';
import { preferencesCache } from '../../web/src/lib/profile/preferences.ts';
import { type Profile } from '../../web/src/lib/profile/profile-rules.ts';
import { dismissFollowCard } from '../../web/src/lib/programs/follow-card.ts';
import { dismissSummary } from '../../web/src/lib/programs/program-summary-rules.ts';
import { parseRestState } from '../../web/src/lib/workout/rest-timer-rules.ts';
import { saveRestState } from '../../web/src/lib/workout/rest-timer-store.ts';
import { saveSessionBaseline } from '../../web/src/lib/workout/session-baseline-store.ts';
import { parseTrainingDeviceSettings } from '../../web/src/lib/workout/training-device-rules.ts';
import {
  answerNotifyPrompt,
  claimRestAlert,
  saveTrainingDeviceSettings,
} from '../../web/src/lib/workout/training-device-store.ts';
import { collectionCache, type SavedCollection } from '../../web/src/offline/collection-cache.ts';
import { createLocalDraftStore, fallbackKeyFor, readFallbackRecord } from '../../web/src/offline/draft-store.ts';
import { type ItemsCache, saveItemsCache } from '../../web/src/offline/items-cache.ts';
import { profileCache } from '../../web/src/offline/profile-cache.ts';
import { programListCache } from '../../web/src/offline/program-list-cache.ts';
import { diaryClaimsCache, diaryFactsCache } from '../../web/src/offline/diaries-cache.ts';
import { questsCache } from '../../web/src/offline/quests-cache.ts';
import { companionPetStore } from '../../web/src/lib/collection/companion-pet-store.ts';
import { standingCache } from '../../web/src/offline/standing-cache.ts';
import { weeklyGoalCache } from '../../web/src/offline/weekly-goal-cache.ts';
import { STAT_FAMILIES, statFamilyCache } from '../../web/src/offline/stats-cache.ts';
import { forgetUserDeviceData, forgetUserProgressData } from '../../web/src/offline/user-device-data.ts';
import { installCardKey } from '../../web/src/pwa/install-state.ts';
import { diaryFacts } from '../domain/diary-fixtures.ts';
import { workout } from './draft-store.contract.ts';
import { MemoryStorage } from './memory-storage.ts';
import { storeRecord } from './stored-enrollment-fixture.ts';

const LEAVING_USER = '11111111-1111-4111-8111-111111111111';
const STAYING_USER = '22222222-2222-4222-8222-222222222222';

const WEB_SRC = join(import.meta.dirname, '../../web/src');

const NAMES_THAT_ARE_NOT_STORAGE_KEYS = new Set([
  'gainscape.rest-alert',
  'gainscape.drafts',
  'gainscape.data-changes',
  'gainscape.finish.',
]);
const DEVICE_KEYS_WITHOUT_USER_DATA = new Set([CHUNK_RELOAD_KEY, FINISH_WINDOW_OVERRIDE_KEY]);

const EXERCISE: Exercise = {
  id: 'bench',
  key: 'bench',
  name: 'Barbell Bench Press',
  equipment: 'barbell',
  custom: false,
  archived: false,
  skillShares: [],
  modality: 'lift',
  loadType: 'external',
  compound: true,
};

const SUMMARY = {
  sessionId: 'session-a',
  xpBySkill: {},
  levelUps: [],
  prs: [],
  drops: [],
} as unknown as SessionSummary;

let local: MemoryStorage;
let session: MemoryStorage;

beforeEach(() => {
  local = new MemoryStorage();
  session = new MemoryStorage();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', session);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function rememberSummary(userId: string): void {
  session.setItem('gainscape.last-summary', JSON.stringify({ userId, summary: SUMMARY }));
}

async function writeEveryStore(userId: string): Promise<void> {
  saveCachedExercises(local, userId, [EXERCISE]);
  local.setItem(`gainscape.exercises.v1.${userId}`, JSON.stringify({ v: 1, userId, exercises: [] }));
  local.setItem(`gainscape.exercises.v2.${userId}`, JSON.stringify({ v: 2, userId, exercises: [] }));
  saveCachedExerciseNotes(local, userId, { bench: 'Pause on the chest.' });
  saveLastSeenRelease(local, userId, '0.4.0');
  saveOnboardingDone(local, userId);
  savePlateSettings(local, userId, parsePlateSettings(null));
  preferencesCache.save(local, userId, { unitPref: 'lb', effortInputMode: 'rpe' });
  dismissSummary(local, userId, 'program-a:week-1');
  dismissFollowCard(local, userId);
  saveRestState(local, userId, parseRestState(null));
  saveSessionBaseline(local, userId, { asOf: '2026-10-05T08:00:00.000Z', strength: {}, records: null });
  saveTrainingDeviceSettings(local, userId, parseTrainingDeviceSettings(null));
  claimRestAlert(local, userId, 1_000);
  answerNotifyPrompt(local, userId);
  collectionCache.save(local, userId, { rows: {} } as unknown as SavedCollection);
  saveItemsCache(local, userId, { catalog: { items: [] }, inventory: [] } as unknown as ItemsCache);
  profileCache.save(local, userId, { username: 'lifter' } as unknown as Profile);
  storeRecord(local, userId, {});
  programListCache.save(local, userId, []);
  standingCache.save(local, userId, { skills: [], xpBySkillId: {} });
  questsCache.save(local, userId, { quests: [], progress: [], completions: [], exerciseNames: {} });
  diaryClaimsCache.save(local, userId, ['iron_easy']);
  diaryFactsCache.save(local, userId, diaryFacts());
  saveLastSeenNumber(local, userId, 'total-level', 12);
  local.setItem(`gainscape.seen-levels.v1.${userId}`, JSON.stringify({ userId, value: { totalLevel: 12 } }));
  weeklyGoalCache.save(local, userId, {
    weekStart: '2026-10-19',
    goal: 3,
    sessionsThisWeek: 1,
    streakWeeks: 0,
    nextGoal: null,
  });
  for (const family of STAT_FAMILIES) statFamilyCache(family).save(local, userId, { entry: [] });
  local.setItem(`gainscape.stats.v1.${userId}`, JSON.stringify({ userId, value: {} }));
  companionPetStore.save(local, userId, 'pet-item');
  local.setItem(installCardKey(userId), 'due');
  await createLocalDraftStore(local).put(userId, 10, workout(`session-of-${userId}`));
  rememberSummary(userId);
}

function entriesOf(storage: Storage): [string, string][] {
  return Array.from({ length: storage.length }, (_, index) => {
    const key = storage.key(index) ?? '';
    return [key, storage.getItem(key) ?? ''];
  });
}

function entriesMentioning(storage: Storage, userId: string): [string, string][] {
  return entriesOf(storage).filter(([key, value]) => key.includes(userId) || value.includes(userId));
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function storageKeyNamesInSource(): string[] {
  const names = sourceFiles(WEB_SRC).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/['`](gainscape\.[\w.-]*)/g)].map((match) => match[1] ?? ''),
  );
  return [...new Set(names)].filter(
    (name) => !NAMES_THAT_ARE_NOT_STORAGE_KEYS.has(name) && !DEVICE_KEYS_WITHOUT_USER_DATA.has(name),
  );
}

describe('forgetting a user on this device', () => {
  it('clears every key and value of that user and keeps the other user', async () => {
    await writeEveryStore(LEAVING_USER);
    await writeEveryStore(STAYING_USER);
    const stayingBefore = entriesMentioning(local, STAYING_USER);
    rememberSummary(LEAVING_USER);

    await forgetUserDeviceData(
      { localStorage: local, sessionStorage: session, draftStore: createLocalDraftStore(local) },
      LEAVING_USER,
    );

    const leftovers = entriesMentioning(local, LEAVING_USER).map(([key]) => key);
    expect(leftovers).toEqual([fallbackKeyFor(LEAVING_USER)]);
    expect(readFallbackRecord(local, LEAVING_USER)?.kind).toBe('forgotten');
    expect(entriesMentioning(session, LEAVING_USER)).toEqual([]);
    expect(entriesMentioning(local, STAYING_USER)).toEqual(stayingBefore);
  });

  it('keeps the remembered summary of another user in this tab', async () => {
    rememberSummary(STAYING_USER);
    await forgetUserDeviceData(
      { localStorage: local, sessionStorage: session, draftStore: createLocalDraftStore(local) },
      LEAVING_USER,
    );
    expect(entriesMentioning(session, STAYING_USER)).toHaveLength(1);
  });

  it('writes a per-user key for every gainscape storage key named in the web source', async () => {
    await writeEveryStore(LEAVING_USER);
    const writtenKeys = [...entriesOf(local), ...entriesOf(session)]
      .filter(([key, value]) => key.includes(LEAVING_USER) || value.includes(LEAVING_USER))
      .map(([key]) => key);
    const unwritten = storageKeyNamesInSource().filter((name) => !writtenKeys.some((key) => key.startsWith(name)));
    expect(unwritten).toEqual([]);
  });

  it('forgets the progress of a reset account and keeps its device choices', async () => {
    await writeEveryStore(LEAVING_USER);
    await writeEveryStore(STAYING_USER);
    const stayingBefore = entriesMentioning(local, STAYING_USER);

    await forgetUserProgressData(
      { localStorage: local, sessionStorage: session, draftStore: createLocalDraftStore(local) },
      LEAVING_USER,
    );

    const kept = entriesMentioning(local, LEAVING_USER).map(([key]) => key.replace(LEAVING_USER, '<user>'));
    expect(kept.sort()).toEqual([
      'gainscape.companion-pet.v1.<user>',
      'gainscape.follow-card.<user>',
      'gainscape.install-card.<user>',
      'gainscape.notify-prompt.<user>',
      'gainscape.onboarding.<user>',
      'gainscape.plates.<user>',
      'gainscape.preferences.<user>',
      'gainscape.rest-alerted.<user>',
      'gainscape.rest.<user>',
      'gainscape.training-device.<user>',
      'gainscape.whats-new.last-seen.<user>',
      fallbackKeyFor('<user>'),
    ]);
    expect(readFallbackRecord(local, LEAVING_USER)?.kind).toBe('forgotten');
    expect(entriesMentioning(session, LEAVING_USER)).toEqual([]);
    expect(entriesMentioning(local, STAYING_USER)).toEqual(stayingBefore);
  });
});
