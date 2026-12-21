import { type CharacterLook, LIFT_DIP_ROWS, pressingCharacter } from './character-sprites.ts';
import { type Pixel, type Sprite } from './pixel-sprites.ts';

export const PRESS_COLS = 72;
export const PRESS_STAGE_ROWS = 42;
export const PRESS_FRAMES = ['shoulders', 'dip', 'lockout', 'clank', 'racked'] as const;
export type PressFrame = (typeof PRESS_FRAMES)[number];

const INK = '#000';
const STEEL = '#9a9488';
const STEEL_LIGHT = '#ece6da';
const PLATE = '#d64541';
const CHANGE_PLATE = '#f2c230';
const UPRIGHT = '#7a6a52';
const UPRIGHT_LIGHT = '#958468';
const LIGHT = '#ffd166';
const FLOOR = '#5c4f3d';
const FLOOR_LIT = '#7a6a52';
const SKIN = '#d8c8a8';
const SPARK = '#ffe27a';

const FIGURE_LEFT = 24;
const FIGURE_TOP = 7;
const FLOOR_ROW = 39;
const RACKED_BAR_ROW = 16;
const LOCKOUT_BAR_ROW = 7;

function mirrored(boxes: readonly Pixel[]): Pixel[] {
  return [...boxes, ...boxes.map((box) => ({ ...box, x: PRESS_COLS - box.x - box.w }))];
}

function plate(x: number, w: number, reach: number, fill: string, barRow: number): Pixel[] {
  const top = barRow - reach;
  const h = 2 * reach + 2;
  return [
    { x, y: top, w, h, fill: INK },
    { x: x + 1, y: top + 1, w: w - 2, h: h - 2, fill },
    { x: x + 1, y: top + 1, w: 1, h: h - 2, fill: STEEL_LIGHT, opacity: 0.35 },
  ];
}

function barbell(row: number): Pixel[] {
  return [
    { x: 3, y: row - 1, w: PRESS_COLS - 6, h: 4, fill: INK },
    { x: 4, y: row, w: PRESS_COLS - 8, h: 1, fill: STEEL_LIGHT },
    { x: 4, y: row + 1, w: PRESS_COLS - 8, h: 1, fill: STEEL },
    ...mirrored([...plate(6, 4, 4, CHANGE_PLATE, row), ...plate(9, 5, 6, PLATE, row)]),
  ];
}

const LIGHT_BANDS = 6;

function spotlight(): Pixel[] {
  return Array.from({ length: LIGHT_BANDS }, (_, band) => {
    const inset = 24 - band * 4;
    return {
      x: inset,
      y: Math.round((band * FLOOR_ROW) / LIGHT_BANDS),
      w: PRESS_COLS - 2 * inset,
      h: Math.round(((band + 1) * FLOOR_ROW) / LIGHT_BANDS) - Math.round((band * FLOOR_ROW) / LIGHT_BANDS),
      fill: LIGHT,
      opacity: 0.1,
    };
  });
}

function rack(): Pixel[] {
  return mirrored([
    { x: 17, y: 8, w: 5, h: FLOOR_ROW - 8, fill: INK },
    { x: 18, y: 9, w: 3, h: FLOOR_ROW - 9, fill: UPRIGHT },
    { x: 18, y: 9, w: 1, h: FLOOR_ROW - 9, fill: UPRIGHT_LIGHT },
    ...[12, 24, 30].map((y) => ({ x: 19, y, w: 1, h: 2, fill: INK })),
    { x: 14, y: FLOOR_ROW - 2, w: 11, h: 2, fill: INK },
    { x: 15, y: FLOOR_ROW - 2, w: 9, h: 1, fill: UPRIGHT },
  ]);
}

const HOOKS: Pixel[] = mirrored([
  { x: 16, y: RACKED_BAR_ROW + 1, w: 7, h: 4, fill: INK },
  { x: 17, y: RACKED_BAR_ROW + 2, w: 5, h: 2, fill: STEEL },
]);

const SPARKS: Pixel[] = mirrored([
  { x: 15, y: 11, w: 1, h: 2, fill: SPARK },
  { x: 19, y: 9, w: 1, h: 3, fill: SPARK },
  { x: 23, y: 11, w: 1, h: 2, fill: SPARK },
  { x: 24, y: 14, w: 2, h: 1, fill: SPARK },
]);

function grips(look: CharacterLook, row: number): Pixel[] {
  return mirrored([
    { x: 26, y: row - 1, w: 5, h: 4, fill: INK },
    { x: 27, y: row - 1, w: 3, h: 3, fill: look.gear.gloves ?? SKIN },
    { x: 27, y: row + 1, w: 3, h: 1, fill: INK, opacity: 0.25 },
  ]);
}

function sprite(pixels: Pixel[]): Sprite {
  return { cols: PRESS_COLS, rows: PRESS_STAGE_ROWS, pixels };
}

function onStage(figure: Sprite): Pixel[] {
  return figure.pixels.map((pixel) => ({ ...pixel, x: pixel.x + FIGURE_LEFT, y: pixel.y + FIGURE_TOP }));
}

export const PRESS_STAGE: Sprite = sprite([
  ...spotlight(),
  { x: 0, y: FLOOR_ROW, w: PRESS_COLS, h: 1, fill: FLOOR },
  { x: 6, y: FLOOR_ROW, w: PRESS_COLS - 12, h: 1, fill: FLOOR_LIT },
  { x: 0, y: FLOOR_ROW + 1, w: PRESS_COLS, h: 2, fill: FLOOR, opacity: 0.5 },
  ...rack(),
]);

export function pressFrames(look: CharacterLook): Record<PressFrame, Sprite> {
  const bent = onStage(pressingCharacter(look, 'bent'));
  return {
    shoulders: sprite([...HOOKS, ...bent, ...barbell(RACKED_BAR_ROW), ...grips(look, RACKED_BAR_ROW)]),
    dip: sprite([
      ...HOOKS,
      ...onStage(pressingCharacter(look, 'bent', LIFT_DIP_ROWS)),
      ...barbell(RACKED_BAR_ROW + LIFT_DIP_ROWS),
      ...grips(look, RACKED_BAR_ROW + LIFT_DIP_ROWS),
    ]),
    lockout: sprite([
      ...HOOKS,
      ...onStage(pressingCharacter(look, 'raised')),
      ...barbell(LOCKOUT_BAR_ROW),
      ...grips(look, LOCKOUT_BAR_ROW),
    ]),
    clank: sprite([...bent, ...barbell(RACKED_BAR_ROW), ...HOOKS, ...grips(look, RACKED_BAR_ROW), ...SPARKS]),
    racked: sprite([...barbell(RACKED_BAR_ROW), ...HOOKS, ...onStage(pressingCharacter(look, 'raised'))]),
  };
}
