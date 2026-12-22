import { describe, expect, it } from 'vitest';
import type { DropSummary, LiftRecordSummary } from '../../supabase/functions/_shared/domain/types.ts';
import {
  shareCardAlt,
  shareCardFileName,
  type ShareCardInput,
  shareCardModel,
} from '../../web/src/features/summary/share-card-rules.ts';
import type { CatalogItem } from '../../web/src/lib/collection/item-rules.ts';
import type { CardioExercise, LiftExercise, Skill } from '../../web/src/lib/exercises/catalog-rules.ts';

function skill(key: string, name: string, modality: Skill['modality'] = 'lift'): Skill {
  return { id: key, key, name, sortOrder: 0, combatWeight: 0, modality };
}

const SKILLS = [skill('chest', 'Chest'), skill('arms', 'Arms'), skill('endurance', 'Endurance', 'cardio')];

const exerciseBase = { equipment: 'barbell', custom: false, archived: false, skillShares: [] };
const bench: LiftExercise = {
  ...exerciseBase,
  id: 'bench',
  name: 'Barbell Bench Press',
  modality: 'lift',
  loadType: 'external',
};
const curl: LiftExercise = { ...bench, id: 'curl', name: 'Curl' };
const pullUp: LiftExercise = { ...bench, id: 'pull-up', name: 'Pull-up', loadType: 'bodyweight_plus' };
const run: CardioExercise = {
  ...exerciseBase,
  id: 'run',
  name: 'Running',
  modality: 'cardio',
  activity: { paceUnit: 'per_km', referencePaceSPerKm: null, maxEffort: 'max', tracksDistance: true, shares: [] },
};

function repMax(exerciseId: string, loadKg: number, previousLoadKg: number | null, reps = 5): LiftRecordSummary {
  return {
    kind: 'rep_max',
    exerciseId,
    setId: `${exerciseId}-${loadKg}`,
    reps,
    loadKg,
    previousLoadKg,
    previousReps: null,
  };
}

function item(id: string, changes: Partial<CatalogItem>): CatalogItem {
  return {
    id,
    key: id,
    name: id,
    kind: 'material',
    rarity: 'common',
    tier: null,
    gearSlot: null,
    icon: 'scraps',
    description: '',
    grantsChallengeId: null,
    sortOrder: 0,
    ...changes,
  };
}

const ITEMS = [
  item('scraps', { name: 'Rookie scraps' }),
  item('belt', { name: 'Titan belt', kind: 'gear', rarity: 'rare', tier: 'titan', icon: 'belt' }),
  item('crown', { name: 'Mythic chalk', kind: 'gear', rarity: 'legendary', tier: 'mythic', icon: 'chalk' }),
  item('pelican', { name: 'Pelican', kind: 'pet', rarity: 'legendary', icon: 'pelican' }),
];

function drop(itemId: string): DropSummary {
  return { dropId: `drop-${itemId}`, setId: 's', itemId, itemKey: itemId, quantity: 1, source: 'regular' };
}

function input(changes: Partial<ShareCardInput> = {}): ShareCardInput {
  return {
    summary: {
      xpBySkill: { chest: 1200, arms: 300 },
      levelUps: [],
      prs: [],
      startedAt: '2026-12-21T17:00:00.000Z',
      endedAt: '2026-12-21T18:12:00.000Z',
    },
    localDate: '2026-12-21',
    skills: SKILLS,
    exercises: [bench, curl, pullUp, run],
    drops: [],
    items: ITEMS,
    unit: 'kg',
    look: { shirt: { fill: 'a', dark: 'b' }, gear: {} },
    pet: null,
    scene: null,
    bodyweightKg: 80,
    ...changes,
  };
}

function withSummary(changes: Partial<ShareCardInput['summary']>, rest: Partial<ShareCardInput> = {}): ShareCardInput {
  return input({ ...rest, summary: { ...input().summary, ...changes } });
}

describe('shareCardModel', () => {
  it('shows a plain workout as its date, duration, total XP and character only', () => {
    expect(shareCardModel(input())).toEqual({
      date: 'Mon, 21 Dec 2026',
      duration: '1 h 12 min',
      headline: 'Workout complete!',
      mood: 'plain',
      xp: '+1,500',
      levelUps: [],
      record: null,
      drop: null,
      look: input().look,
      pose: 'lifting',
      pet: null,
      scene: null,
    });
  });

  it('leaves out a duration it does not know, and rounds a fraction of XP away', () => {
    const model = shareCardModel(withSummary({ startedAt: undefined, xpBySkill: { chest: 10.4, arms: 3.3 } }));
    expect(model.duration).toBeNull();
    expect(model.xp).toBe('+14');
  });

  it('leaves out a duration under a minute, which only says the workout was logged afterwards', () => {
    expect(shareCardModel(withSummary({ endedAt: '2026-12-21T17:00:20.000Z' })).duration).toBeNull();
    expect(shareCardModel(withSummary({ endedAt: '2026-12-21T17:01:00.000Z' })).duration).toBe('1 min');
  });

  it('picks the record with the biggest gain, in the unit the lifter reads', () => {
    const prs = [repMax('bench', 100, 97.5), repMax('curl', 30, 20, 8)];
    expect(shareCardModel(withSummary({ prs })).record).toEqual({
      exercise: 'Curl',
      value: '8RM 30 kg',
      previous: 'was 20 kg',
      others: 1,
    });
    expect(shareCardModel(withSummary({ prs }, { unit: 'lb' })).record).toMatchObject({
      value: '8RM 66.1 lb',
      previous: 'was 44.1 lb',
    });
  });

  it('weighs a weighted bodyweight record by body and plates together, not by the plates alone', () => {
    const prs = [repMax('pull-up', 5, 2.5), repMax('bench', 110, 100)];
    expect(shareCardModel(withSummary({ prs })).record).toMatchObject({ exercise: 'Barbell Bench Press', others: 1 });
  });

  it('prefers the heaviest lift when every record is a first', () => {
    const prs = [repMax('curl', 20, null), repMax('bench', 80, null, 3), repMax('bench', 70, null, 5)];
    expect(shareCardModel(withSummary({ prs })).record).toEqual({
      exercise: 'Barbell Bench Press',
      value: '3RM 80 kg',
      previous: 'first record',
      others: 2,
    });
  });

  it('words a cardio record by its biggest gain, in kilometres or miles', () => {
    const prs = [
      {
        kind: 'cardio' as const,
        exerciseId: 'run',
        setId: 'r',
        records: [
          { kind: 'distance' as const, value: 10_000, previous: 5000 },
          { kind: 'duration' as const, value: 3600, previous: 3000 },
        ],
      },
    ];
    const cardio = { xpBySkill: { endurance: 900 }, prs };
    expect(shareCardModel(withSummary(cardio)).record).toEqual({
      exercise: 'Running',
      value: '10 km',
      previous: 'was 5 km',
      others: 0,
    });
    expect(shareCardModel(withSummary(cardio, { unit: 'lb' })).record?.value).toBe('6.21 mi');
  });

  it('lists every level up, the biggest first, by skill name', () => {
    const levelUps = [
      { skill: 'chest', from: 41, to: 42 },
      { skill: 'arms', from: 49, to: 50 },
      { skill: 'unknown', from: 1, to: 2 },
    ];
    const model = shareCardModel(withSummary({ levelUps }));
    expect(model.levelUps).toEqual([
      { skill: 'arms', name: 'Arms', level: 50, tier: 'milestone' },
      { skill: 'chest', name: 'Chest', level: 42, tier: 'normal' },
      { skill: 'unknown', name: 'Unknown', level: 2, tier: 'normal' },
    ]);
  });

  it('shows only the rarest drop, a pet above everything, and nothing for an unknown item', () => {
    expect(shareCardModel(input({ drops: [drop('scraps'), drop('belt')] })).drop).toEqual({
      icon: 'belt',
      color: '#6fa8dc',
      name: 'Titan belt',
      label: 'Rare',
      rarity: 'rare',
    });
    expect(shareCardModel(input({ drops: [drop('crown'), drop('pelican')] })).drop).toMatchObject({
      name: 'Pelican',
      label: 'New pet',
    });
    expect(shareCardModel(input({ drops: [drop('gone')] })).drop).toBeNull();
  });

  it.each([
    [
      'Chest level 99!',
      'grand',
      { levelUps: [{ skill: 'chest', from: 98, to: 99 }], prs: [repMax('bench', 1, null)] },
      ['pelican'],
    ],
    ['New pet!', 'grand', { levelUps: [{ skill: 'chest', from: 49, to: 50 }] }, ['pelican']],
    ['Legendary drop!', 'grand', { prs: [repMax('bench', 1, null)] }, ['crown']],
    [
      'Chest level 50!',
      'bright',
      { levelUps: [{ skill: 'chest', from: 49, to: 50 }], prs: [repMax('bench', 1, null)] },
      [],
    ],
    ['New record!', 'bright', { levelUps: [{ skill: 'chest', from: 2, to: 3 }], prs: [repMax('bench', 1, null)] }, []],
    ['2 new records!', 'bright', { prs: [repMax('bench', 1, null), repMax('curl', 1, null)] }, []],
    ['Level up!', 'bright', { levelUps: [{ skill: 'chest', from: 2, to: 3 }] }, ['belt']],
    [
      '2 level ups!',
      'bright',
      {
        levelUps: [
          { skill: 'chest', from: 2, to: 3 },
          { skill: 'arms', from: 2, to: 3 },
        ],
      },
      [],
    ],
    ['Rare drop!', 'bright', {}, ['belt']],
    ['Workout complete!', 'plain', {}, ['scraps']],
  ] as const)('leads with "%s" in a %s mood', (headline, mood, summary, drops) => {
    const model = shareCardModel(
      withSummary(summary as Partial<ShareCardInput['summary']>, { drops: drops.map((itemId) => drop(itemId)) }),
    );
    expect([model.headline, model.mood]).toEqual([headline, mood]);
  });

  it('puts a pet that just dropped beside the character, and the companion otherwise', () => {
    const companion = item('fox', { kind: 'pet', icon: 'fox' });
    expect(shareCardModel(input({ pet: companion })).pet?.icon).toBe('fox');
    expect(shareCardModel(input({ pet: companion, drops: [drop('pelican')] })).pet?.icon).toBe('pelican');
  });

  it('flexes after something to celebrate, lifts after lifting and stands after cardio only', () => {
    const pose = (changes: Partial<ShareCardInput['summary']>) => shareCardModel(withSummary(changes)).pose;
    expect(pose({ prs: [repMax('bench', 100, 95)] })).toBe('flexing');
    expect(pose({ xpBySkill: { chest: 10, endurance: 500 } })).toBe('lifting');
    expect(pose({ xpBySkill: { endurance: 500 } })).toBe('idle');
  });

  it('carries nothing personal: no session id, effort, note or bodyweight reach the picture', () => {
    const summary = {
      ...input().summary,
      sessionId: 'secret-session',
      sessionRpe: 9,
      notes: 'secret note',
      bodyweightKg: 81.3,
    };
    const text = JSON.stringify(shareCardModel(input({ summary })));
    expect(text).not.toMatch(/secret|81\.3|RPE/i);
  });
});

describe('shareCardAlt', () => {
  it('says what the picture shows in one sentence', () => {
    const levelUps = [{ skill: 'chest', from: 41, to: 42 }];
    const prs = [repMax('bench', 100, 95), repMax('curl', 20, null)];
    expect(shareCardAlt(shareCardModel(withSummary({ levelUps, prs }, { drops: [drop('belt')] })))).toBe(
      'Picture of your workout: Mon, 21 Dec 2026, 1 h 12 min, +1,500 XP, Chest level 42, record Barbell Bench Press 5RM 100 kg, Titan belt',
    );
  });
});

describe('shareCardFileName', () => {
  it('names the picture after the day', () => {
    expect(shareCardFileName('2026-12-21')).toBe('gainscape-2026-12-21.png');
  });
});
