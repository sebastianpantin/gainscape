import { describe, expect, it } from 'vitest';
import { MAX_LEVEL, xpForLevel } from '@domain/index.ts';
import {
  levelsUpFrom,
  type SkillXpPart,
  trackedSkill,
  type TrackerInput,
  trackerText,
} from '../../web/src/features/workout/xp-tracker-rules.ts';

const chest = (xp: number): SkillXpPart => ({ skillKey: 'chest', xp });
const arms = (xp: number): SkillXpPart => ({ skillKey: 'arms', xp });
const legs = (xp: number): SkillXpPart => ({ skillKey: 'legs', xp });
const set = (id: string, done = true) => ({ id, done });

function input(overrides: Partial<TrackerInput> = {}): TrackerInput {
  return {
    exercises: [{ sets: [set('a'), set('b')] }, { sets: [set('c', false)] }],
    skillXp: [
      [
        [chest(60), arms(40)],
        [chest(30), arms(20)],
      ],
      [[legs(500)]],
    ],
    standingXp: new Map([
      ['chest', xpForLevel(21)],
      ['arms', 0],
      ['legs', 0],
    ]),
    skillNames: new Map([
      ['chest', 'Chest'],
      ['legs', 'Legs'],
    ]),
    lastSetId: 'b',
    ...overrides,
  };
}

describe('trackedSkill', () => {
  it('follows the skill the last set gave most, with the XP of every done set on top of the standing', () => {
    const xp = xpForLevel(21) + 90;
    expect(trackedSkill(input())).toEqual({
      skillKey: 'chest',
      skillName: 'Chest',
      gainedXp: 90,
      xp,
      level: 21,
      predicted: false,
      xpToNextLevel: xpForLevel(22) - xp,
      fraction: (xp - xpForLevel(21)) / (xpForLevel(22) - xpForLevel(21)),
    });
  });

  it('marks a level the workout is predicted to reach', () => {
    const standingXp = new Map([['chest', xpForLevel(22) - 90]]);
    expect(trackedSkill(input({ standingXp }))).toMatchObject({ level: 22, predicted: true, fraction: 0 });
  });

  it('falls back to the last done set that gave XP after a reload, an untick or a warm-up', () => {
    expect(trackedSkill(input({ lastSetId: null }))?.skillKey).toBe('chest');
    expect(trackedSkill(input({ lastSetId: 'c' }))?.skillKey).toBe('chest');
    const exercises = [{ sets: [set('a'), set('b')] }, { sets: [set('c')] }];
    expect(trackedSkill(input({ exercises, lastSetId: null }))?.skillKey).toBe('legs');
    expect(trackedSkill(input({ exercises, lastSetId: 'a' }))?.skillKey).toBe('chest');
    const skillXp = [[[chest(60)], [chest(30)]], [[]]];
    expect(trackedSkill(input({ exercises, skillXp, lastSetId: 'c' }))?.skillKey).toBe('chest');
  });

  it('still shows what a skill gained without a standing', () => {
    const tracked = trackedSkill(input({ standingXp: null }));
    expect(tracked).toMatchObject({
      skillName: 'Chest',
      gainedXp: 90,
      level: null,
      xpToNextLevel: null,
      fraction: null,
    });
  });

  it('shows nothing before the first set with XP', () => {
    expect(trackedSkill(input({ exercises: [{ sets: [set('a', false)] }], skillXp: [[[chest(60)]]] }))).toBeNull();
    expect(trackedSkill(input({ skillXp: [[[], []], [[]]] }))).toBeNull();
    expect(trackedSkill(input({ exercises: [], skillXp: [] }))).toBeNull();
  });

  it('has a full bar and no next level at the highest level, and names a skill it does not know', () => {
    const standingXp = new Map([['arms', xpForLevel(MAX_LEVEL)]]);
    const skillXp = [[[arms(60)], [arms(30)]], [[]]];
    expect(trackedSkill(input({ standingXp, skillXp }))).toMatchObject({
      skillName: 'Arms',
      level: MAX_LEVEL,
      xpToNextLevel: null,
      fraction: 1,
    });
  });
});

describe('trackerText', () => {
  const tracked = trackedSkill(input())!;

  it('writes the level and the XP left as previews', () => {
    expect(trackerText({ ...tracked, xpToNextLevel: 1060 })).toEqual({ title: 'Chest 21', detail: '~1,060 XP to 22' });
    expect(trackerText({ ...tracked, level: 22, predicted: true, xpToNextLevel: 60 })).toEqual({
      title: 'Chest ~22',
      detail: '~60 XP to 23',
    });
  });

  it('writes the XP gained when there is no next level to count to', () => {
    expect(trackerText({ ...tracked, level: null, xpToNextLevel: null })).toEqual({
      title: 'Chest',
      detail: '+~90 XP',
    });
    expect(trackerText({ ...tracked, level: MAX_LEVEL, xpToNextLevel: null }).title).toBe('Chest 99');
  });
});

describe('levelsUpFrom', () => {
  const firstSetOnly = [{ sets: [set('a'), set('b', false)] }, { sets: [set('c', false)] }];
  const tracked = (standing: number, overrides: Partial<TrackerInput> = {}) =>
    trackedSkill(input({ standingXp: new Map([['chest', standing]]), ...overrides }))!;

  it('is true only when the draft before the set was still below the level', () => {
    const before = { exercises: firstSetOnly, skillXp: input().skillXp };
    expect(levelsUpFrom(before, tracked(xpForLevel(22) - 90))).toBe(true);
    expect(levelsUpFrom(before, tracked(xpForLevel(22) - 61))).toBe(true);
    expect(levelsUpFrom(before, tracked(xpForLevel(22) - 60))).toBe(false);
    expect(levelsUpFrom(before, tracked(xpForLevel(22) - 91))).toBe(false);
  });

  it('announces a level once when the new set changes what the earlier sets earn', () => {
    const lowered = [[[chest(50)], [chest(30)]], [[]]];
    const after = tracked(xpForLevel(22) - 60, { skillXp: lowered });
    expect(after.level).toBe(22);
    expect(levelsUpFrom({ exercises: firstSetOnly, skillXp: [[[chest(60)], []], [[]]] }, after)).toBe(false);

    const raised = [[[chest(70)], [chest(5)]], [[]]];
    const reached = tracked(xpForLevel(22) - 65, { skillXp: raised });
    expect(levelsUpFrom({ exercises: firstSetOnly, skillXp: [[[chest(60)], []], [[]]] }, reached)).toBe(true);
  });

  it('is false without a standing', () => {
    expect(levelsUpFrom({ exercises: [], skillXp: [] }, trackedSkill(input({ standingXp: null }))!)).toBe(false);
  });
});
