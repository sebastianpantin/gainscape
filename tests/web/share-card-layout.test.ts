import { describe, expect, it } from 'vitest';
import {
  CARD_COLORS,
  CARD_HEIGHT,
  CARD_WIDTH,
  type CardOp,
  fittedText,
  shareCardLayout,
  shareCardText,
} from '../../web/src/features/summary/share-card-layout.ts';
import type { ShareCardModel } from '../../web/src/features/summary/share-card-rules.ts';
import { sceneFor } from '../../web/src/lib/progress/scene-rules.ts';
import { token } from './token-contrast.ts';

const WIDEST_GLYPH_EM = 0.875;
const measure = (text: string, size: number) => [...text].length * size * WIDEST_GLYPH_EM;

const scene = sceneFor({
  totalLevel: 400,
  recordDates: ['2026-12-21'],
  questPoints: 21,
  streakWeeks: 12,
  diaryTiers: [],
  skillLevels: { chest: 40, back: 40, endurance: 40 },
  today: '2026-12-21',
  hour: 22,
});

const plain: ShareCardModel = {
  date: 'Mon, 21 Dec 2026',
  duration: '1 h 12 min',
  headline: 'Workout complete!',
  mood: 'plain',
  xp: '+1,500',
  levelUps: [],
  record: null,
  drop: null,
  look: { shirt: { fill: '#ffb000', dark: '#b87d00' }, gear: {} },
  pose: 'lifting',
  pet: null,
  scene,
};

const LONG_NAME = 'Single-Arm Behind-the-Back Cable Lateral Raise With a Very Long Custom Name';
const SKILLS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core', 'grip', 'endurance', 'agility', 'mobility'];

function levelUps(count: number): ShareCardModel['levelUps'] {
  return SKILLS.slice(0, count).map((skill, index) => ({
    skill,
    name: skill === 'endurance' ? 'Endurance' : `Shoulders${index}`,
    level: 99 - index,
    tier: index === 0 ? 'max' : 'normal',
  }));
}

const crowded: ShareCardModel = {
  ...plain,
  duration: '23 h 59 min',
  headline: '12 new records!',
  mood: 'grand',
  xp: '+1,234,567',
  levelUps: levelUps(10),
  record: { exercise: LONG_NAME, value: '12RM +1102.3 lb', previous: 'was +1000.5 lb', others: 11 },
  drop: { icon: 'belt', color: '#ffb000', name: LONG_NAME, label: 'Legendary', rarity: 'legendary' },
  pet: { icon: 'pelican', color: '#d8c8a8' },
};

const MODELS: [string, ShareCardModel][] = [
  ['plain', plain],
  ['without a scene or duration', { ...plain, scene: null, duration: null }],
  ['zero XP', { ...plain, xp: '+0' }],
  ['crowded', crowded],
  ['record only', { ...plain, record: crowded.record }],
  ['drop only', { ...plain, drop: crowded.drop }],
  ...SKILLS.map((_, index): [string, ShareCardModel] => [
    `${index + 1} level ups`,
    { ...crowded, levelUps: levelUps(index + 1) },
  ]),
  ['an unbroken name', { ...plain, record: { ...crowded.record!, exercise: 'W'.repeat(80) } }],
];

function texts(ops: readonly CardOp[]) {
  return ops.flatMap((op) => (op.kind === 'text' ? [op] : []));
}

describe('fittedText', () => {
  const sizes = [48, 40, 32];

  it('keeps the largest size that fits', () => {
    expect(fittedText('Bench', { sizes, width: 300, lines: 1, measure })).toEqual({ size: 48, lines: ['Bench'] });
    expect(fittedText('Bench press', { sizes, width: 330, lines: 1, measure })).toEqual({
      size: 32,
      lines: ['Bench press'],
    });
  });

  it('wraps between words before it gives up size', () => {
    expect(fittedText('Barbell bench press', { sizes, width: 600, lines: 2, measure })).toEqual({
      size: 48,
      lines: ['Barbell bench', 'press'],
    });
  });

  it('cuts what still does not fit with an ellipsis, never inside an emoji', () => {
    const cut = fittedText('💪💪💪💪💪💪', { sizes: [32], width: 100, lines: 1, measure });
    expect(cut).toEqual({ size: 32, lines: ['💪💪…'] });
    const wrapped = fittedText(LONG_NAME, { sizes: [32], width: 400, lines: 2, measure });
    expect(wrapped.lines).toHaveLength(2);
    expect(wrapped.lines[1]).toMatch(/…$/);
  });
});

describe('shareCardLayout', () => {
  it.each(MODELS)('keeps everything on the card, on whole pixels: %s', (_name, model) => {
    const ops = shareCardLayout(model, measure);
    for (const op of ops) {
      if (op.kind === 'sprite') {
        expect(Number.isInteger(op.scale) && op.scale > 0).toBe(true);
        expect([op.x, op.y].every(Number.isInteger)).toBe(true);
        const box = op.clip ?? { x: op.x, y: op.y, w: op.sprite.cols * op.scale, h: op.sprite.rows * op.scale };
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.w).toBeLessThanOrEqual(CARD_WIDTH);
        expect(box.y + box.h).toBeLessThanOrEqual(CARD_HEIGHT);
        continue;
      }
      expect([op.x, op.y].every(Number.isInteger)).toBe(true);
      const width = op.kind === 'text' ? measure(op.text, op.size) : op.w;
      const height = op.kind === 'text' ? op.size * 0.625 : op.h;
      expect(op.x, JSON.stringify(op)).toBeGreaterThanOrEqual(0);
      expect(op.y).toBeGreaterThanOrEqual(0);
      expect(op.x + width, JSON.stringify(op)).toBeLessThanOrEqual(CARD_WIDTH);
      expect(op.y + height, JSON.stringify(op)).toBeLessThanOrEqual(CARD_HEIGHT);
    }
  });

  it.each(MODELS)('never lets two texts overlap: %s', (_name, model) => {
    const placed = texts(shareCardLayout(model, measure));
    placed.forEach((text, index) => {
      for (const other of placed.slice(index + 1)) {
        const apart =
          text.x + measure(text.text, text.size) <= other.x ||
          other.x + measure(other.text, other.size) <= text.x ||
          text.y + text.size * 0.625 <= other.y ||
          other.y + other.size * 0.625 <= text.y;
        expect(apart, `${text.text} / ${other.text}`).toBe(true);
      }
    });
  });

  it('draws text only in sizes the display font renders on whole pixels, none too small for a thumbnail', () => {
    for (const [, model] of MODELS)
      for (const { size } of texts(shareCardLayout(model, measure))) {
        expect(size % 8).toBe(0);
        expect(size).toBeGreaterThanOrEqual(32);
      }
  });

  it('makes the scene bigger when there is less to list', () => {
    const sceneScale = (model: ShareCardModel) =>
      Math.max(...shareCardLayout(model, measure).flatMap((op) => (op.kind === 'sprite' && op.clip ? [op.scale] : [])));
    expect(sceneScale(plain)).toBeGreaterThan(sceneScale(crowded));
    expect(sceneScale(crowded)).toBeGreaterThanOrEqual(11);
  });

  it('shows every level up', () => {
    const shown = texts(shareCardLayout(crowded, measure)).map(({ text }) => text);
    for (const { level } of crowded.levelUps) expect(shown).toContain(String(level));
  });

  it('writes the skill names side by side in one size', () => {
    const three = {
      ...crowded,
      levelUps: levelUps(3).map((entry, index) => ({ ...entry, name: ['Arms', 'Shoulders', 'Core'][index] })),
    };
    const names = texts(shareCardLayout(three, measure)).filter(({ text }) => /^(Arms|Should.*|Core)$/.test(text));
    expect(names).toHaveLength(3);
    expect(new Set(names.map(({ size }) => size)).size).toBe(1);
  });

  it('collects the text a font must cover', () => {
    const text = shareCardText({ ...plain, record: { ...crowded.record!, exercise: 'Łydki' } });
    for (const character of 'Łydki') expect(text).toContain(character);
  });

  it.each([...CARD_COLORS])('takes %s from tokens.css', (name) => {
    expect(token(`color-${name}`)).toMatch(/^#/);
  });
});
