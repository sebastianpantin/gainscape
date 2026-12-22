import { formatXp } from '../../lib/format.ts';
import type { UnitPref } from '../../lib/profile/profile-rules.ts';
import { type PreviewRecord, recordGainText, recordLandingLabel } from './record-preview.ts';
import { previewXpLabel, type SetPreview } from './xp-preview.ts';

export const SET_DONE_VIBRATION_MS: readonly number[] = Object.freeze([12]);
export const XP_DROP_MS = 900;
export const LEVEL_UP_DROP_MS = 1900;

export interface SetFeedbackInput {
  label: string;
  wasDone: boolean;
  isDone: boolean;
  preview: () => SetPreview;
  record: () => PreviewRecord | null;
  becameRecord: () => boolean;
  levelUp: () => string | null;
  vibrate: boolean;
  sound: boolean;
  unit: UnitPref;
}

export interface SetDrop {
  xpText: string | null;
  record: boolean;
  recordGain: string | null;
  levelsUp: boolean;
  announcement: string;
}

export interface ShownSetDrop extends SetDrop {
  setId: string;
  key: number;
}

export interface SetFeedback {
  drop: SetDrop | null;
  vibrationMs: readonly number[] | null;
  celebratesRecord: boolean;
}

export function feedbackLabel(exerciseName: string, row: 'set' | 'bout', rowNumber: number): string {
  return `${exerciseName}, ${row} ${rowNumber}`;
}

function earnedText(preview: SetPreview): string | null {
  if (preview.basis === 'unknown') return null;
  if (preview.basis === 'warmup') return 'warm-up';
  if (preview.xp <= 0) return 'no XP';
  return `about ${formatXp(preview.xp)} XP`;
}

export function dropShownMs(drop: SetDrop): number {
  return drop.levelsUp ? LEVEL_UP_DROP_MS : XP_DROP_MS;
}

function setDrop(
  label: string,
  preview: SetPreview,
  record: PreviewRecord | null,
  levelUp: string | null,
  unit: UnitPref,
): SetDrop {
  const earned = earnedText(preview);
  const logged = earned === null ? `${label} logged` : `${label} logged, ${earned}`;
  const news = [
    record === null ? null : recordLandingLabel(record, unit),
    levelUp === null ? null : `Predicted ${levelUp}`,
  ].filter((text) => text !== null);
  return {
    xpText: preview.basis === 'unknown' || preview.xp <= 0 ? null : `+${previewXpLabel(preview)} XP`,
    record: record !== null,
    recordGain: record === null ? null : recordGainText(record, unit),
    levelsUp: levelUp !== null,
    announcement: [logged, ...news].join('. '),
  };
}

export function landsRecord(drop: SetDrop | null): boolean {
  return drop !== null && drop.recordGain !== null;
}

export function setFeedback(input: SetFeedbackInput): SetFeedback {
  const logged = !input.wasDone && input.isDone;
  const drop = logged ? setDrop(input.label, input.preview(), input.record(), input.levelUp(), input.unit) : null;
  if (!input.isDone) return { drop, vibrationMs: null, celebratesRecord: false };
  const anyCue = input.vibrate || input.sound;
  if (anyCue && input.becameRecord()) return { drop, vibrationMs: null, celebratesRecord: true };
  return { drop, vibrationMs: logged && input.vibrate ? SET_DONE_VIBRATION_MS : null, celebratesRecord: false };
}
