import { formatXp } from '../format.ts';
import type { SkillStanding } from './standing-rules.ts';

export interface NearestLevelUp {
  skillKey: string;
  skillName: string;
  xp: number;
  xpToGo: number;
  nextLevel: number;
  xpIntoLevel: number;
  levelXp: number;
}

export function nearestLevelUp(skills: readonly SkillStanding[]): NearestLevelUp | null {
  let nearest: NearestLevelUp | null = null;
  for (const { skill, progress } of skills) {
    if (progress.xp <= 0 || progress.nextLevelXp === null) continue;
    const xpToGo = progress.nextLevelXp - progress.xp;
    if (nearest === null || xpToGo < nearest.xpToGo) {
      nearest = {
        skillKey: skill.key,
        skillName: skill.name,
        xp: progress.xp,
        xpToGo,
        nextLevel: progress.level + 1,
        xpIntoLevel: progress.xp - progress.levelStartXp,
        levelXp: progress.nextLevelXp - progress.levelStartXp,
      };
    }
  }
  return nearest;
}

export function nearestLevelUpText({ skillName, xpToGo, nextLevel }: NearestLevelUp): string {
  return `${skillName} is ${formatXp(xpToGo)} XP from level ${nextLevel}`;
}

export function nearestLevelUpValueText({ xpIntoLevel, levelXp }: NearestLevelUp): string {
  return `${formatXp(xpIntoLevel)} of ${formatXp(levelXp)} XP`;
}
