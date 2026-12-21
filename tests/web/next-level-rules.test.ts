import { levelProgress } from '@domain/index.ts';
import { describe, expect, it } from 'vitest';
import type { Skill } from '../../web/src/lib/exercises/catalog-rules.ts';
import {
  nearestLevelUp,
  nearestLevelUpText,
  nearestLevelUpValueText,
} from '../../web/src/lib/progress/next-level-rules.ts';

function skill(key: string, name: string): Skill {
  return { id: key, key, name } as Skill;
}

function standing(key: string, name: string, xp: number) {
  return { skill: skill(key, name), progress: levelProgress(xp) };
}

describe('nearestLevelUp', () => {
  it('picks the trained skill with the fewest XP to its next level', () => {
    const legs = standing('legs', 'Legs', levelProgress(0).nextLevelXp! - 10);
    const chest = standing('chest', 'Chest', 50);
    const levelTwoXp = levelProgress(0).nextLevelXp!;
    expect(nearestLevelUp([chest, legs])).toEqual({
      skillKey: 'legs',
      skillName: 'Legs',
      xp: levelTwoXp - 10,
      xpToGo: 10,
      nextLevel: 2,
      xpIntoLevel: levelTwoXp - 10,
      levelXp: levelTwoXp,
    });
  });

  it('ignores untrained skills', () => {
    expect(nearestLevelUp([standing('core', 'Core', 0)])).toBeNull();
  });

  it('ignores skills at the level cap', () => {
    expect(nearestLevelUp([standing('arms', 'Arms', 200_000_000)])).toBeNull();
  });
});

describe('nearestLevelUpText', () => {
  it('names the skill, the XP left and the next level', () => {
    expect(
      nearestLevelUpText({
        skillKey: 'legs',
        skillName: 'Legs',
        xp: 1000,
        xpToGo: 1312,
        nextLevel: 41,
        xpIntoLevel: 0,
        levelXp: 1312,
      }),
    ).toBe('Legs is 1,312 XP from level 41');
  });
});

describe('nearestLevelUpValueText', () => {
  it('reads the XP into the level against the XP the level needs', () => {
    expect(
      nearestLevelUpValueText({
        skillKey: 'legs',
        skillName: 'Legs',
        xp: 1000,
        xpToGo: 312,
        nextLevel: 41,
        xpIntoLevel: 1000,
        levelXp: 1312,
      }),
    ).toBe('1,000 of 1,312 XP');
  });
});
