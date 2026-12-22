import type { DropSummary } from '@domain/types.ts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { characterLook } from '../../lib/collection/character-rules.ts';
import type { CatalogItem } from '../../lib/collection/item-rules.ts';
import type { Exercise, Skill } from '../../lib/exercises/catalog-rules.ts';
import { usePreferences } from '../../lib/profile/preferences.ts';
import type { BadgeColor } from '../../lib/profile/profile-rules.ts';
import { type Standing, skillLevelsByKey } from '../../lib/progress/standing-rules.ts';
import {
  loadoutQuery,
  ownedPetsQuery,
  profileQuery,
  diaryClaimsQuery,
  questPointsQuery,
  weeklyGoalQuery,
} from '../../lib/query/queries.ts';
import { deviceLocalDate } from '../../lib/ui/date-bucket-rules.ts';
import { useCompanionPet } from '../workout/use-companion-pet.ts';
import { useGymScene, useRecordDates } from '../workout/use-gym-scene.ts';
import { type ShareCardInput, type ShareCardModel, shareCardModel } from './share-card-rules.ts';

const NO_DROPS: readonly DropSummary[] = [];
const FALLBACK_BADGE_COLOR: BadgeColor = 'gold';

export interface ShareCardFacts {
  userId: string;
  summary: ShareCardInput['summary'];
  drops: readonly DropSummary[];
  lootWaiting: boolean;
  items: readonly CatalogItem[];
  skills: readonly Skill[];
  exercises: readonly Exercise[];
  standing: Standing | null;
}

function dateOr(iso: string | undefined, fallback: Date): Date {
  const date = new Date(iso ?? '');
  return Number.isNaN(date.getTime()) ? fallback : date;
}

export function useShareCardModel(
  { userId, summary, drops, lootWaiting, items, skills, exercises, standing }: ShareCardFacts,
  settled: boolean,
): { model: ShareCardModel | null; localDate: string } {
  const [openedAt] = useState(() => new Date());
  const { unitPref } = usePreferences();
  const startedAt = dateOr(summary.startedAt, openedAt);
  const localDate = deviceLocalDate(startedAt);
  const loadout = useQuery(loadoutQuery(userId));
  const profile = useQuery(profileQuery(userId));
  const pets = useQuery(ownedPetsQuery(userId));
  const questPoints = useQuery(questPointsQuery(userId));
  const diaryClaims = useQuery(diaryClaimsQuery(userId));
  const weeklyGoal = useQuery(weeklyGoalQuery);
  const pet = useCompanionPet(userId, lootWaiting ? drops : NO_DROPS);
  const recordDates = useRecordDates(userId);
  const skillLevels = standing && skillLevelsByKey(standing.skills);
  const scene = useGymScene(
    userId,
    standing &&
      skillLevels && {
        totalLevel: standing.totalLevel,
        skillLevels,
        recordDates: recordDates ?? [],
        today: localDate,
        hour: dateOr(summary.endedAt, startedAt).getHours(),
      },
  );
  const [shown, setShown] = useState<string | null>(null);

  const loading =
    recordDates === undefined ||
    [loadout, profile, pets, questPoints, diaryClaims, weeklyGoal].some((query) => query.isFetching);
  if (settled && !loading) {
    const next = JSON.stringify(
      shareCardModel({
        summary,
        localDate,
        skills,
        exercises,
        drops: lootWaiting ? NO_DROPS : drops,
        items,
        unit: unitPref,
        look: characterLook(
          loadout.data?.slots ?? [],
          profile.data?.loaded.badgeColor ?? FALLBACK_BADGE_COLOR,
          skillLevels,
        ),
        pet,
        scene,
        bodyweightKg: profile.data?.loaded.bodyweightKg ?? null,
      }),
    );
    if (next !== shown) setShown(next);
  }
  return { model: shown === null ? null : (JSON.parse(shown) as ShareCardModel), localDate };
}
