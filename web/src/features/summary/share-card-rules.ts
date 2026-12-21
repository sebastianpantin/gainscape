import type { DropSummary, PersonalRecordSummary, SessionSummary } from '@domain/types.ts';
import type { CharacterLook, CharacterPose } from '../../components/character-sprites.ts';
import type { ItemIconKind } from '../../components/pixel-sprites.ts';
import { type CatalogItem, colorFor, dropRank, type ItemRarity } from '../../lib/collection/item-rules.ts';
import type { Exercise, Skill } from '../../lib/exercises/catalog-rules.ts';
import { formatSessionDate, formatXp, sessionXp } from '../../lib/format.ts';
import { capitalized, labelOfKey } from '../../lib/names.ts';
import type { LevelUpTier } from '../../lib/platform/celebration-effects.ts';
import type { UnitPref } from '../../lib/profile/profile-rules.ts';
import type { Scene } from '../../lib/progress/scene-rules.ts';
import { relativeRecordGain } from '../../lib/workout/record-gain-rules.ts';
import { recordParts, type RecordParts } from '../../lib/workout/record-text-rules.ts';
import { formatSessionDuration, type RememberedTiming } from '../../lib/workout/session-timing-rules.ts';
import { levelUpTakeover, takeoverKicker } from './reveal-rules.ts';

export interface ShareCardInput {
  summary: Pick<SessionSummary, 'xpBySkill' | 'levelUps' | 'prs'> & Pick<RememberedTiming, 'startedAt' | 'endedAt'>;
  localDate: string;
  skills: readonly Skill[];
  exercises: readonly Exercise[];
  drops: readonly DropSummary[];
  items: readonly CatalogItem[];
  unit: UnitPref;
  look: CharacterLook;
  pet: CatalogItem | null;
  scene: Scene | null;
}

export type ShareCardMood = 'plain' | 'bright' | 'grand';

export interface ShareCardLevelUp {
  skill: string;
  name: string;
  level: number;
  tier: LevelUpTier;
}

export interface ShareCardRecord extends RecordParts {
  others: number;
}

export interface ShareCardDrop {
  icon: ItemIconKind;
  color: string;
  name: string;
  label: string;
  rarity: ItemRarity;
}

export interface ShareCardModel {
  date: string;
  duration: string | null;
  headline: string;
  mood: ShareCardMood;
  xp: string;
  levelUps: ShareCardLevelUp[];
  record: ShareCardRecord | null;
  drop: ShareCardDrop | null;
  look: CharacterLook;
  pose: CharacterPose;
  pet: { icon: ItemIconKind; color: string } | null;
  scene: Scene | null;
}

function estimatedOneRepMaxKg(record: PersonalRecordSummary): number {
  return record.kind === 'cardio' ? 0 : (record.loadKg ?? 0) * (1 + record.reps / 30);
}

function bestRecord(records: readonly PersonalRecordSummary[]): PersonalRecordSummary | undefined {
  return [...records].sort(
    (left, right) =>
      relativeRecordGain(right) - relativeRecordGain(left) || estimatedOneRepMaxKg(right) - estimatedOneRepMaxKg(left),
  )[0];
}

function rarestItem(drops: readonly DropSummary[], items: readonly CatalogItem[]): CatalogItem | null {
  return drops
    .flatMap((drop) => items.find((item) => item.id === drop.itemId) ?? [])
    .reduce<CatalogItem | null>(
      (rarest, item) => (rarest === null || dropRank(item) > dropRank(rarest) ? item : rarest),
      null,
    );
}

interface Moment {
  headline: string;
  mood: ShareCardMood;
}

function momentOf(
  levelUps: ShareCardInput['summary']['levelUps'],
  recordCount: number,
  item: CatalogItem | null,
): Moment {
  const takeover = levelUpTakeover(levelUps);
  if (takeover?.tier === 'max') return { headline: takeoverKicker('max', 1), mood: 'grand' };
  if (item?.kind === 'pet') return { headline: 'New pet!', mood: 'grand' };
  if (item?.rarity === 'legendary') return { headline: 'Legendary drop!', mood: 'grand' };
  if (takeover?.tier === 'milestone') return { headline: takeoverKicker('milestone', 1), mood: 'bright' };
  if (recordCount > 0)
    return { headline: recordCount === 1 ? 'New record!' : `${recordCount} new records!`, mood: 'bright' };
  if (takeover) return { headline: takeoverKicker(takeover.tier, takeover.entries.length), mood: 'bright' };
  if (item?.rarity === 'rare') return { headline: 'Rare drop!', mood: 'bright' };
  return { headline: 'Workout complete!', mood: 'plain' };
}

function poseOf(
  mood: ShareCardMood,
  xpBySkill: Readonly<Record<string, number>>,
  skills: readonly Skill[],
): CharacterPose {
  if (mood !== 'plain') return 'flexing';
  const lifted = skills.some((skill) => skill.modality === 'lift' && (xpBySkill[skill.key] ?? 0) > 0);
  return lifted ? 'lifting' : 'idle';
}

export function shareCardModel(input: ShareCardInput): ShareCardModel {
  const { summary, localDate, skills, exercises, drops, items, unit, look, pet, scene } = input;
  const best = bestRecord(summary.prs);
  const item = rarestItem(drops, items);
  const companion = item?.kind === 'pet' ? item : pet;
  const { headline, mood } = momentOf(summary.levelUps, summary.prs.length, item);
  return {
    date: formatSessionDate(localDate),
    duration: summary.startedAt && summary.endedAt ? formatSessionDuration(summary.startedAt, summary.endedAt) : null,
    headline,
    mood,
    xp: `+${formatXp(Math.round(sessionXp(summary)))}`,
    levelUps: (levelUpTakeover(summary.levelUps)?.entries ?? []).map(({ skill, to, tier }) => ({
      skill,
      name: skills.find(({ key }) => key === skill)?.name ?? labelOfKey(skill),
      level: to,
      tier,
    })),
    record: best
      ? {
          ...recordParts(
            best,
            exercises.find(({ id }) => id === best.exerciseId),
            unit,
          ),
          others: summary.prs.length - 1,
        }
      : null,
    drop: item && {
      icon: item.icon,
      color: colorFor(item),
      name: item.name,
      label: item.kind === 'pet' ? 'New pet' : capitalized(item.rarity),
      rarity: item.rarity,
    },
    look,
    pose: poseOf(mood, summary.xpBySkill, skills),
    pet: companion && { icon: companion.icon, color: colorFor(companion) },
    scene,
  };
}

export function shareCardAlt({ date, duration, xp, levelUps, record, drop }: ShareCardModel): string {
  const parts = [
    date,
    duration,
    `${xp} XP`,
    ...levelUps.map(({ name, level }) => `${name} level ${level}`),
    record && `record ${record.exercise} ${record.value}`,
    drop?.name,
  ];
  return `Picture of your workout: ${parts.filter(Boolean).join(', ')}`;
}

export function shareCardFileName(localDate: string): string {
  return `gainscape-${localDate}.png`;
}
