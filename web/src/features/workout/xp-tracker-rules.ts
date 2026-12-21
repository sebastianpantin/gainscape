import { levelForXp, levelProgress } from '@domain/index.ts';
import { formatXp } from '../../lib/format.ts';
import { labelOfKey } from '../../lib/names.ts';

export interface SkillXpPart {
  skillKey: string;
  xp: number;
}

interface EarnedXp {
  exercises: readonly { sets: readonly { id: string; done: boolean }[] }[];
  skillXp: readonly (readonly (readonly SkillXpPart[])[])[];
}

export interface TrackerInput extends EarnedXp {
  standingXp: ReadonlyMap<string, number> | null;
  skillNames: ReadonlyMap<string, string>;
  lastSetId: string | null;
}

export interface TrackedSkill {
  skillKey: string;
  skillName: string;
  gainedXp: number;
  xp: number | null;
  level: number | null;
  predicted: boolean;
  xpToNextLevel: number | null;
  fraction: number | null;
}

function mostGained(parts: readonly SkillXpPart[]): SkillXpPart {
  return parts.reduce((most, part) => (part.xp > most.xp ? part : most));
}

function earningSets({ exercises, skillXp }: EarnedXp): { id: string; parts: readonly SkillXpPart[] }[] {
  return exercises.flatMap((exercise, exerciseIndex) =>
    exercise.sets.flatMap((set, setIndex) => {
      const parts = skillXp[exerciseIndex]?.[setIndex] ?? [];
      return set.done && parts.length > 0 ? [{ id: set.id, parts }] : [];
    }),
  );
}

function gainOf(skillKey: string, earning: readonly { parts: readonly SkillXpPart[] }[]): number {
  return earning
    .flatMap(({ parts }) => parts)
    .reduce((sum, part) => (part.skillKey === skillKey ? sum + part.xp : sum), 0);
}

export function trackedSkill({
  exercises,
  skillXp,
  standingXp,
  skillNames,
  lastSetId,
}: TrackerInput): TrackedSkill | null {
  const earning = earningSets({ exercises, skillXp });
  const last = earning.find((set) => set.id === lastSetId) ?? earning.at(-1);
  if (last === undefined) return null;
  const { skillKey } = mostGained(last.parts);
  const gainedXp = gainOf(skillKey, earning);
  const named = { skillKey, skillName: skillNames.get(skillKey) ?? labelOfKey(skillKey), gainedXp };
  const startXp = standingXp?.get(skillKey);
  if (startXp === undefined)
    return { ...named, xp: null, level: null, predicted: false, xpToNextLevel: null, fraction: null };
  const { level, xp, nextLevelXp, fractionToNextLevel } = levelProgress(startXp + gainedXp);
  return {
    ...named,
    xp,
    level,
    predicted: level > levelForXp(startXp),
    xpToNextLevel: nextLevelXp === null ? null : nextLevelXp - xp,
    fraction: fractionToNextLevel,
  };
}

export function levelsUpFrom(before: EarnedXp, { skillKey, gainedXp, xp, level }: TrackedSkill): boolean {
  if (xp === null || level === null) return false;
  return levelForXp(xp - gainedXp + gainOf(skillKey, earningSets(before))) < level;
}

export function trackerText({
  skillName,
  gainedXp,
  level,
  predicted,
  xpToNextLevel,
}: Omit<TrackedSkill, 'skillKey' | 'xp' | 'fraction'>): { title: string; detail: string } {
  return {
    title: level === null ? skillName : `${skillName} ${predicted ? '~' : ''}${level}`,
    detail:
      level === null || xpToNextLevel === null
        ? `+~${formatXp(gainedXp)} XP`
        : `~${formatXp(xpToNextLevel)} XP to ${level + 1}`,
  };
}
