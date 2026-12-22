import type { PersonalRecordSummary } from '@domain/types.ts';
import { characterLook } from '../../lib/collection/character-rules.ts';
import type { EquippedGear } from '../../lib/collection/gear-rules.ts';
import type { CatalogItem } from '../../lib/collection/item-rules.ts';
import type { Exercise, Skill } from '../../lib/exercises/catalog-rules.ts';
import { type Scene, sceneFor } from '../../lib/progress/scene-rules.ts';
import { type ShareCardInput, type ShareCardModel, shareCardModel } from '../summary/share-card-rules.ts';

const SKILL_NAMES = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  arms: 'Arms',
  legs: 'Legs',
  core: 'Core',
  grip: 'Grip',
  endurance: 'Endurance',
  agility: 'Agility',
  mobility: 'Mobility',
};
const CARDIO_SKILLS = new Set(['endurance', 'agility', 'mobility']);
const SKILLS: Skill[] = Object.entries(SKILL_NAMES).map(([key, name], sortOrder) => ({
  id: key,
  key,
  name,
  sortOrder,
  combatWeight: 0,
  modality: CARDIO_SKILLS.has(key) ? 'cardio' : 'lift',
}));

const LONG_EXERCISE_NAME = 'Single-Arm Behind-the-Back Cable Lateral Raise With Pause';

function lift(id: string, name: string): Exercise {
  return {
    id,
    name,
    equipment: 'barbell',
    custom: false,
    archived: false,
    skillShares: [],
    modality: 'lift',
    loadType: 'external',
  };
}

const EXERCISES: Exercise[] = [
  lift('bench', 'Barbell Bench Press'),
  lift('deadlift', 'Deadlift'),
  lift('long', LONG_EXERCISE_NAME),
  {
    id: 'run',
    name: 'Running',
    equipment: 'other',
    custom: false,
    archived: false,
    skillShares: [],
    modality: 'cardio',
    activity: { paceUnit: 'per_km', referencePaceSPerKm: null, maxEffort: 'max', tracksDistance: true, shares: [] },
  },
];

function item(id: CatalogItem['icon'], changes: Partial<CatalogItem>): CatalogItem {
  return {
    id,
    key: id,
    name: id,
    kind: 'gear',
    rarity: 'common',
    tier: null,
    gearSlot: null,
    icon: id,
    description: '',
    grantsChallengeId: null,
    sortOrder: 0,
    ...changes,
  };
}

const PELICAN = item('pelican', { name: 'Pec Pelican', kind: 'pet', rarity: 'legendary' });
const FOX = item('fox', { name: 'Hurdle Fox', kind: 'pet', rarity: 'legendary' });
const ITEMS = [
  PELICAN,
  FOX,
  item('belt', { name: 'Ascendant belt', rarity: 'legendary', tier: 'ascendant' }),
  item('gloves', { name: 'Forged gloves', rarity: 'rare', tier: 'forged' }),
  item('scraps', { name: 'Rookie scraps', kind: 'material', tier: 'rookie' }),
];

function gear(tier: EquippedGear['tier'], slots: readonly EquippedGear['slot'][]): EquippedGear[] {
  return slots.map((slot) => ({ slot, tier, itemId: slot, itemKey: slot, name: slot }));
}

function levels(level: number): Record<string, number> {
  return Object.fromEntries(Object.keys(SKILL_NAMES).map((key) => [key, level]));
}

function gym(level: number, hour: number, changes: { today?: string; streakWeeks?: number } = {}): Scene {
  const { today = '2026-10-12', streakWeeks = 12 } = changes;
  return sceneFor({
    totalLevel: level * 10,
    recordDates: level < 5 ? [] : [today, today, '2026-06-01'],
    questPoints: level,
    streakWeeks,
    diaryTiers: [],
    skillLevels: levels(level),
    today,
    hour,
  });
}

function repMax(
  exerciseId: string,
  reps: number,
  loadKg: number,
  previousLoadKg: number | null,
): PersonalRecordSummary {
  return {
    kind: 'rep_max',
    exerciseId,
    setId: `${exerciseId}-${reps}`,
    reps,
    loadKg,
    previousLoadKg,
    previousReps: null,
  };
}

function levelUpsFrom(entries: Partial<Record<keyof typeof SKILL_NAMES, number>>) {
  return Object.entries(entries).map(([skill, to]) => ({ skill, from: to - 1, to }));
}

function dropsOf(...itemIds: CatalogItem['icon'][]): ShareCardInput['drops'] {
  return itemIds.map((itemId) => ({
    dropId: itemId,
    setId: itemId,
    itemId,
    itemKey: itemId,
    quantity: 1,
    source: 'regular',
  }));
}

function sample(summary: Partial<ShareCardInput['summary']>, changes: Partial<ShareCardInput> = {}): ShareCardModel {
  return shareCardModel({
    summary: {
      xpBySkill: { chest: 1640, arms: 480 },
      levelUps: [],
      prs: [],
      startedAt: '2026-10-12T16:00:00Z',
      endedAt: '2026-10-12T16:52:00Z',
      ...summary,
    },
    localDate: '2026-10-12',
    skills: SKILLS,
    exercises: EXERCISES,
    drops: [],
    items: ITEMS,
    unit: 'kg',
    look: characterLook(gear('grinder', ['belt', 'shoes']), 'blue', levels(20)),
    pet: null,
    scene: gym(12, 12),
    bodyweightKg: 80,
    ...changes,
  });
}

export const SHARE_CARD_SAMPLES: readonly { name: string; model: ShareCardModel }[] = [
  { name: 'Plain workout', model: sample({}) },
  {
    name: 'Record and level ups',
    model: sample(
      {
        xpBySkill: { chest: 3120, shoulders: 890, arms: 640 },
        levelUps: levelUpsFrom({ chest: 42, shoulders: 38, arms: 35 }),
        prs: [repMax('bench', 5, 102.5, 97.5), repMax('bench', 3, 107.5, 105)],
      },
      {
        look: characterLook(gear('tempered', ['belt', 'shoes', 'gloves', 'sleeves']), 'green', levels(40)),
        pet: PELICAN,
        scene: gym(40, 19),
        drops: dropsOf('gloves', 'scraps'),
      },
    ),
  },
  {
    name: 'Level 99',
    model: sample(
      {
        xpBySkill: { back: 9120, legs: 5210, grip: 2100 },
        levelUps: levelUpsFrom({ back: 99 }),
        prs: [repMax('deadlift', 1, 260, 252.5)],
        endedAt: '2026-10-12T17:41:00Z',
      },
      {
        unit: 'lb',
        look: characterLook(
          gear('ascendant', ['belt', 'shoes', 'gloves', 'sleeves', 'straps', 'chalk']),
          'gold',
          levels(90),
        ),
        pet: FOX,
        scene: gym(90, 22),
      },
    ),
  },
  {
    name: 'Legendary drop',
    model: sample(
      { levelUps: levelUpsFrom({ chest: 21 }) },
      {
        look: characterLook(gear('forged', ['belt', 'shoes', 'straps']), 'rust', levels(60)),
        scene: gym(30, 6),
        drops: dropsOf('belt', 'scraps'),
      },
    ),
  },
  {
    name: 'New pet',
    model: sample(
      {},
      { pet: PELICAN, drops: dropsOf('pelican'), scene: gym(30, 12, { today: '2026-12-21' }), localDate: '2026-12-21' },
    ),
  },
  {
    name: 'Cardio only',
    model: sample(
      {
        xpBySkill: { endurance: 1310, agility: 240 },
        prs: [
          {
            kind: 'cardio',
            exerciseId: 'run',
            setId: 'run',
            records: [{ kind: 'distance', value: 12_400, previous: 10_000 }],
          },
        ],
      },
      { look: characterLook(gear('titan', ['shoes', 'sleeves']), 'stone', levels(45)), scene: gym(25, 7) },
    ),
  },
  {
    name: 'First workout, everything levels',
    model: sample(
      {
        xpBySkill: { chest: 240 },
        levelUps: levelUpsFrom({
          chest: 9,
          back: 4,
          shoulders: 7,
          arms: 6,
          legs: 11,
          core: 3,
          grip: 2,
          endurance: 5,
          agility: 2,
          mobility: 2,
        }),
        prs: [repMax('bench', 5, 60, null)],
      },
      { look: characterLook([], 'blue', levels(3)), scene: gym(1, 12, { streakWeeks: 0 }), drops: dropsOf('scraps') },
    ),
  },
  {
    name: 'Longest names',
    model: sample(
      {
        xpBySkill: { chest: 1_234_567 },
        levelUps: levelUpsFrom({ shoulders: 61, endurance: 60, mobility: 50, agility: 47, chest: 45 }),
        prs: Array.from({ length: 12 }, (_, index) => repMax('long', index + 1, 502.5, 497.5)),
        endedAt: '2026-10-13T15:59:00Z',
      },
      {
        unit: 'lb',
        look: characterLook(gear('mythic', ['belt', 'shoes', 'gloves']), 'stone', levels(60)),
        pet: FOX,
        scene: gym(60, 21),
        drops: dropsOf('belt'),
      },
    ),
  },
  {
    name: 'Nothing loaded',
    model: sample({ startedAt: undefined }, { look: characterLook([], 'blue'), scene: null }),
  },
];
