import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GEAR_SLOTS } from '../../supabase/functions/_shared/domain/crafting.ts';
import { BUILD_TIERS, type CharacterLook } from '../../web/src/components/character-sprites.ts';
import {
  PRESS_COLS,
  PRESS_FRAMES,
  PRESS_STAGE,
  PRESS_STAGE_ROWS,
  pressFrames,
} from '../../web/src/components/press-sprites.ts';
import { type Sprite } from '../../web/src/components/pixel-sprites.ts';

const tokenColours = new Set(
  [
    ...readFileSync(join(import.meta.dirname, '../../web/src/styles/tokens.css'), 'utf8').matchAll(
      /#[0-9a-f]{3,6}\b/gi,
    ),
  ].map((match) => match[0].toLowerCase()),
);
const SHIRT = { fill: '#6fa8dc', dark: '#3d7dd8' };
const GEAR_TINT = '#b784e0';
const PLATE_RED = '#d64541';
const looks: CharacterLook[] = [
  { shirt: SHIRT, gear: {} },
  ...BUILD_TIERS.map((tier) => ({
    shirt: SHIRT,
    gear: Object.fromEntries(GEAR_SLOTS.map((slot) => [slot, GEAR_TINT])),
    build: { arms: tier, frame: tier },
  })),
];

function plateTop(sprite: Sprite): number {
  return Math.min(...sprite.pixels.filter((pixel) => pixel.fill === PLATE_RED).map((pixel) => pixel.y));
}

describe('pressFrames', () => {
  it('stays on the stage in token colours for every build and full gear', () => {
    for (const sprite of [PRESS_STAGE, ...looks.flatMap((look) => Object.values(pressFrames(look)))]) {
      expect([sprite.cols, sprite.rows]).toEqual([PRESS_COLS, PRESS_STAGE_ROWS]);
      for (const { x, y, w, h, fill } of sprite.pixels) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(w).toBeGreaterThan(0);
        expect(h).toBeGreaterThan(0);
        expect(x + w).toBeLessThanOrEqual(PRESS_COLS);
        expect(y + h).toBeLessThanOrEqual(PRESS_STAGE_ROWS);
        if (fill !== GEAR_TINT) expect(tokenColours.has(fill.toLowerCase()), fill).toBe(true);
      }
    }
  });

  it('dips, presses the bar overhead and leaves it on the rack at shoulder height', () => {
    const frames = pressFrames(looks[0]);
    const shoulders = plateTop(frames.shoulders);
    expect(plateTop(frames.dip)).toBeGreaterThan(shoulders);
    expect(plateTop(frames.lockout)).toBeLessThan(shoulders);
    expect(plateTop(frames.clank)).toBe(shoulders);
    expect(plateTop(frames.racked)).toBe(shoulders);
  });

  it('draws a different picture for every frame', () => {
    const frames = pressFrames(looks[0]);
    expect(new Set(PRESS_FRAMES.map((frame) => JSON.stringify(frames[frame]))).size).toBe(PRESS_FRAMES.length);
  });
});
