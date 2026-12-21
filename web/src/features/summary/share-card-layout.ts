import { characterFrames } from '../../components/character-sprites.ts';
import {
  isSkillKey,
  itemSprite,
  LEVEL_UP,
  LOGO,
  SKILL_SPRITES,
  type Sprite,
  TROPHY,
} from '../../components/pixel-sprites.ts';
import {
  SCENE_COLS,
  SCENE_ROWS,
  SCENE_VISIBLE_FROM_COL,
  SCENE_VISIBLE_TO_COL,
  sceneArt,
} from '../../components/scene-sprites.ts';
import type { ItemRarity } from '../../lib/collection/item-rules.ts';
import type { ShareCardLevelUp, ShareCardModel, ShareCardMood } from './share-card-rules.ts';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

export const CARD_COLORS = [
  'accent',
  'accent-dark',
  'accent-light',
  'background',
  'background-dots',
  'bevel',
  'chrome',
  'danger-fill',
  'panel',
  'panel-border',
  'panel-border-highlight',
  'panel-current',
  'panel-shade',
  'rare',
  'text',
  'text-muted',
  'well',
  'xp',
] as const;
export type CardColor = (typeof CARD_COLORS)[number];

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type RectOp = Box & { kind: 'rect'; color: CardColor; opacity?: number };
export type TextOp = { kind: 'text'; text: string; x: number; y: number; size: number; color: CardColor };
export type SpriteOp = { kind: 'sprite'; sprite: Sprite; x: number; y: number; scale: number; clip?: Box };
export type CardOp = RectOp | TextOp | SpriteOp;

export type MeasureText = (text: string, size: number) => number;

const FONT_PIXELS_PER_EM = 8;
const CAP_FONT_PIXELS = 5;

export function capHeight(size: number): number {
  return (size / FONT_PIXELS_PER_EM) * CAP_FONT_PIXELS;
}

interface FitRules {
  sizes: readonly number[];
  width: number;
  lines: number;
  measure: MeasureText;
}

export interface FittedText {
  size: number;
  lines: string[];
}

function wrapped(text: string, size: number, { width, measure }: FitRules): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const current = lines.at(-1);
    const joined = current === undefined ? word : `${current} ${word}`;
    if (current !== undefined && measure(joined, size) <= width) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

function cutToWidth(text: string, size: number, { width, measure }: FitRules): string {
  const characters = [...text];
  while (characters.length > 0 && measure(`${characters.join('').trimEnd()}…`, size) > width) characters.pop();
  return `${characters.join('').trimEnd()}…`;
}

export function fittedText(text: string, rules: FitRules): FittedText {
  const { sizes, width, lines: mostLines, measure } = rules;
  for (const size of sizes) {
    const lines = wrapped(text, size, rules);
    if (lines.length <= mostLines && lines.every((line) => measure(line, size) <= width)) return { size, lines };
  }
  const size = sizes[sizes.length - 1];
  const lines = wrapped(text, size, rules);
  const firstTooWide = lines.findIndex((line) => measure(line, size) > width);
  const lastShown = Math.min(mostLines - 1, firstTooWide === -1 ? mostLines - 1 : firstTooWide);
  return {
    size,
    lines: [...lines.slice(0, lastShown), cutToWidth(lines.slice(lastShown).join(' '), size, rules)],
  };
}

const FRAME = 12;
const RULE = 4;
const INNER = { x: FRAME, w: CARD_WIDTH - 2 * FRAME, bottom: CARD_HEIGHT - FRAME };
const HEADER_HEIGHT = 96;
const MARGIN = 24;
const CONTENT = { x: INNER.x + MARGIN, w: INNER.w - 2 * MARGIN };
const GAP = 16;
const HERO_GAP = 28;
const BOTTOM_PAD = 20;

function rect(x: number, y: number, w: number, h: number, color: CardColor, opacity?: number): RectOp {
  return opacity === undefined ? { kind: 'rect', x, y, w, h, color } : { kind: 'rect', x, y, w, h, color, opacity };
}

function textAt(text: string, x: number, y: number, size: number, color: CardColor): TextOp {
  return { kind: 'text', text, x: Math.round(x), y: Math.round(y), size, color };
}

const FRAME_COLORS: Record<ShareCardMood, readonly [CardColor, CardColor]> = {
  plain: ['panel-border-highlight', 'panel-border'],
  bright: ['accent', 'accent-dark'],
  grand: ['accent-light', 'accent'],
};

const DOT_STEP = 24;
const DOT = 4;

function backdrop(mood: ShareCardMood): CardOp[] {
  const [outer, inner] = FRAME_COLORS[mood];
  const dots: CardOp[] = [];
  for (let y = FRAME + DOT_STEP / 2; y < INNER.bottom; y += DOT_STEP)
    for (let x = FRAME + DOT_STEP / 2; x < INNER.x + INNER.w; x += DOT_STEP)
      dots.push(rect(x, y, DOT, DOT, 'background-dots'));
  return [
    rect(0, 0, CARD_WIDTH, CARD_HEIGHT, outer),
    rect(4, 4, CARD_WIDTH - 8, CARD_HEIGHT - 8, inner),
    rect(8, 8, CARD_WIDTH - 16, CARD_HEIGHT - 16, 'bevel'),
    rect(INNER.x, FRAME, INNER.w, INNER.bottom - FRAME, 'background'),
    ...dots,
  ];
}

const LOGO_SCALE = 4;
const BRAND = 'Gainscape';
const BRAND_SIZE = 48;
const SMALL = 32;

function header({ date, duration }: ShareCardModel, measure: MeasureText): CardOp[] {
  const right = INNER.x + INNER.w - MARGIN;
  const middle = FRAME + HEADER_HEIGHT / 2;
  const logoWidth = LOGO.cols * LOGO_SCALE;
  const lines = duration === null ? [date] : [date, duration];
  const linesHeight = lines.length * capHeight(SMALL) + (lines.length - 1) * GAP;
  return [
    rect(INNER.x, FRAME, INNER.w, HEADER_HEIGHT, 'chrome'),
    rect(INNER.x, FRAME, INNER.w, 4, 'panel-border'),
    rect(INNER.x, FRAME + HEADER_HEIGHT, INNER.w, RULE, 'bevel'),
    {
      kind: 'sprite',
      sprite: LOGO,
      x: CONTENT.x,
      y: middle - (LOGO.rows * LOGO_SCALE) / 2,
      scale: LOGO_SCALE,
    },
    textAt(BRAND, CONTENT.x + logoWidth + 12, middle - capHeight(BRAND_SIZE) / 2, BRAND_SIZE, 'accent'),
    ...lines.map((line, index) =>
      textAt(
        line,
        right - measure(line, SMALL),
        middle - linesHeight / 2 + index * (capHeight(SMALL) + GAP),
        SMALL,
        index === 0 ? 'text' : 'text-muted',
      ),
    ),
  ];
}

const SCENE_TOP = FRAME + HEADER_HEIGHT + RULE;
const SMALLEST_SCENE_SCALE = 11;
const LARGEST_SCENE_SCALE = 24;
const CENTER_COL_ALONE = 72;
const CENTER_COL_WITH_PET = 79;
const CHARACTER_LEFT_COL = 60;
const CHARACTER_TOP_ROW = 2;
const PET_LEFT_COL = 87;
const PET_TOP_ROW = 24;

const SHADOWS = [
  { col: 65, cols: 14, row: 33 },
  { col: 66, cols: 12, row: 34 },
];
const PET_SHADOW = { col: 88, cols: 10, row: 35 };

const RAY_CENTER = { col: 72, row: 15 };
const RAY_COUNT = 14;
const RAY_ROWS = 30;
const RAY_OPACITY = 0.2;
const DIMMED_OPACITY = 0.45;

function rayCells(fromCol: number, toCol: number): { col: number; row: number; cols: number }[] {
  const runs: { col: number; row: number; cols: number }[] = [];
  for (let row = 0; row < RAY_ROWS; row++) {
    for (let col = fromCol; col < toCol; col++) {
      const angle = Math.atan2(row + 0.5 - RAY_CENTER.row, col + 0.5 - RAY_CENTER.col) / (2 * Math.PI);
      if (Math.floor((angle + 1) * RAY_COUNT * 2) % 2 !== 0) continue;
      const run = runs.at(-1);
      if (run && run.row === row && run.col + run.cols === col) run.cols++;
      else runs.push({ col, row, cols: 1 });
    }
  }
  return runs;
}

const SPARKLES: readonly { col: number; row: number; color: CardColor; big: boolean }[] = [
  { col: 59, row: 5, color: 'accent-light', big: true },
  { col: 85, row: 9, color: 'accent-light', big: true },
  { col: 87, row: 3, color: 'text', big: false },
  { col: 61, row: 14, color: 'text', big: false },
  { col: 57, row: 20, color: 'accent', big: false },
  { col: 86, row: 19, color: 'text', big: false },
];

const FIREWORKS: readonly { col: number; row: number; color: CardColor }[] = [
  { col: 53, row: 9, color: 'danger-fill' },
  { col: 95, row: 9, color: 'rare' },
  { col: 112, row: 8, color: 'xp' },
];

const BURST_ARMS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];
const STRAIGHT_ARM = [2, 3, 4, 6];
const DIAGONAL_ARM = [2, 3, 5];

function burstDots(): { dx: number; dy: number; tip: boolean }[] {
  return BURST_ARMS.flatMap(([dx, dy]) => {
    const steps = dx === 0 || dy === 0 ? STRAIGHT_ARM : DIAGONAL_ARM;
    return steps.map((step, index) => ({ dx: dx * step, dy: dy * step, tip: index === steps.length - 1 }));
  });
}

function celebration(mood: ShareCardMood): { col: number; row: number; color: CardColor }[] {
  if (mood === 'plain') return [];
  const sparkles = SPARKLES.flatMap(({ col, row, color, big }) =>
    [
      [0, 0],
      ...(big
        ? [
            [0, -1],
            [0, 1],
            [-1, 0],
            [1, 0],
          ]
        : []),
    ].map(([dx, dy]) => ({
      col: col + dx,
      row: row + dy,
      color,
    })),
  );
  if (mood === 'bright') return sparkles;
  const bursts = FIREWORKS.flatMap(({ col, row, color }) => [
    { col, row, color: 'text' as const },
    ...burstDots().map(({ dx, dy, tip }) => ({
      col: col + dx,
      row: row + dy,
      color: tip ? ('accent-light' as const) : color,
    })),
  ]);
  return [...sparkles, ...bursts];
}

function gymScene({ look, pose, pet, scene, mood }: ShareCardModel, scale: number): CardOp[] {
  const clip: Box = { x: INNER.x, y: SCENE_TOP, w: INNER.w, h: SCENE_ROWS * scale };
  const shownCols = INNER.w / scale;
  const leftCol = Math.min(
    SCENE_VISIBLE_TO_COL - shownCols,
    Math.max(SCENE_VISIBLE_FROM_COL, (pet ? CENTER_COL_WITH_PET : CENTER_COL_ALONE) - shownCols / 2),
  );
  const originX = Math.round(INNER.x - leftCol * scale);
  const at = (sprite: Sprite, col: number, row: number): SpriteOp => ({
    kind: 'sprite',
    sprite,
    x: originX + col * scale,
    y: SCENE_TOP + row * scale,
    scale,
    clip,
  });
  const cells = (col: number, row: number, cols: number, color: CardColor, opacity?: number): RectOp[] => {
    const x = Math.max(clip.x, originX + col * scale);
    const right = Math.min(clip.x + clip.w, originX + (col + cols) * scale);
    return right > x ? [rect(x, SCENE_TOP + row * scale, right - x, scale, color, opacity)] : [];
  };
  const { still, frames } = sceneArt(scene);
  const [figure, moved] = characterFrames(look, pose);
  return [
    at(still, 0, 0),
    at(frames[0], 0, 0),
    ...(mood === 'grand'
      ? [
          rect(clip.x, clip.y, clip.w, clip.h, 'background', DIMMED_OPACITY),
          ...rayCells(0, SCENE_COLS).flatMap(({ col, row, cols }) =>
            cells(col, row, cols, 'accent-light', RAY_OPACITY),
          ),
        ]
      : []),
    ...SHADOWS.flatMap(({ col, cols, row }) => cells(col, row, cols, 'bevel', 0.35)),
    ...(pet ? cells(PET_SHADOW.col, PET_SHADOW.row, PET_SHADOW.cols, 'bevel', 0.35) : []),
    at(pose === 'flexing' ? moved : figure, CHARACTER_LEFT_COL, CHARACTER_TOP_ROW),
    ...(pet ? [at(itemSprite(pet.icon, pet.color), PET_LEFT_COL, PET_TOP_ROW)] : []),
    ...celebration(mood).flatMap(({ col, row, color }) => cells(col, row, 1, color)),
    rect(INNER.x, clip.y + clip.h, INNER.w, RULE, 'bevel'),
  ];
}

const HEADLINE_SIZES = [80, 72, 64, 56, 48, 40];
const XP_SIZES = [208, 192, 176, 160, 144, 128, 112, 96];
const XP_UNIT = 'XP';

interface Block {
  height: number;
  draw: (y: number) => CardOp[];
}

function hero({ headline, xp, mood }: ShareCardModel, measure: MeasureText): Block {
  const title = fittedText(headline, { sizes: HEADLINE_SIZES, width: CONTENT.w, lines: 1, measure });
  const unitSize = (size: number) => ((size / 2) % FONT_PIXELS_PER_EM === 0 ? size / 2 : size / 2 + 4);
  const widthAt = (size: number) => measure(xp, size) + size / FONT_PIXELS_PER_EM + measure(XP_UNIT, unitSize(size));
  const size = XP_SIZES.find((candidate) => widthAt(candidate) <= CONTENT.w) ?? XP_SIZES[XP_SIZES.length - 1];
  const numberTop = capHeight(title.size) + HERO_GAP;
  return {
    height: numberTop + capHeight(size) + size / FONT_PIXELS_PER_EM,
    draw: (y) => {
      const left = (CARD_WIDTH - widthAt(size)) / 2;
      const [line] = title.lines;
      return [
        textAt(
          line,
          (CARD_WIDTH - measure(line, title.size)) / 2,
          y,
          title.size,
          mood === 'plain' ? 'text' : 'accent-light',
        ),
        textAt(xp, left, y + numberTop, size, 'accent'),
        textAt(
          XP_UNIT,
          left + measure(xp, size) + size / FONT_PIXELS_PER_EM,
          y + numberTop + capHeight(size) - capHeight(unitSize(size)),
          unitSize(size),
          'accent',
        ),
      ];
    },
  };
}

interface PanelStyle {
  fill?: CardColor;
  light?: CardColor;
  shade?: CardColor;
}

function panel(
  { x, y, w, h }: Box,
  { fill = 'panel', light = 'panel-border', shade = 'panel-shade' }: PanelStyle = {},
): CardOp[] {
  const edge = 4;
  return [
    rect(x, y, w, h, 'bevel'),
    rect(x + edge, y + edge, w - 2 * edge, h - 2 * edge, shade),
    rect(x + edge, y + edge, w - 3 * edge, h - 3 * edge, light),
    rect(x + 2 * edge, y + 2 * edge, w - 4 * edge, h - 4 * edge, fill),
  ];
}

const HONOURED: PanelStyle = { fill: 'panel-current', light: 'accent', shade: 'accent-dark' };

function iconSlot(sprite: Sprite, x: number, y: number, size: number, scale: number, edge: CardColor): CardOp[] {
  return [
    rect(x, y, size, size, edge),
    rect(x + 4, y + 4, size - 8, size - 8, 'well'),
    {
      kind: 'sprite',
      sprite,
      x: Math.round(x + (size - sprite.cols * scale) / 2),
      y: Math.round(y + (size - sprite.rows * scale) / 2),
      scale,
    },
  ];
}

const NAMED_CHIPS_UP_TO = 6;
const CHIP_COLUMNS = [1, 1, 2, 3, 2, 3, 3, 4, 4, 5, 5] as const;
const MOST_CHIPS = CHIP_COLUMNS.length - 1;
const CHIP_PAD = 16;
const SINGLE_CHIP = { height: 136, iconScale: 8, nameSizes: [80, 72, 64, 56, 48, 40, 32], levelSize: 128 };
const NAMED_CHIP = { height: 104, iconScale: 5, nameSizes: [48, 40, 32], levelSize: 64 };
const SHORT_CHIP = { height: 84, iconScale: 5, levelSize: 56 };

function skillSprite(skill: string): Sprite {
  return isSkillKey(skill) ? SKILL_SPRITES[skill] : LEVEL_UP;
}

function levelColor({ tier }: ShareCardLevelUp): CardColor {
  return tier === 'normal' ? 'xp' : 'accent-light';
}

function chipPanel(entry: ShareCardLevelUp, box: Box): CardOp[] {
  return panel(box, entry.tier === 'normal' ? {} : HONOURED);
}

function chipIcon(entry: ShareCardLevelUp, { x, y, h }: Box, scale: number): SpriteOp {
  const sprite = skillSprite(entry.skill);
  return { kind: 'sprite', sprite, x: x + CHIP_PAD, y: Math.round(y + (h - sprite.rows * scale) / 2), scale };
}

const LEVEL_WORD = 'Level';

function singleChip(entry: ShareCardLevelUp, box: Box, measure: MeasureText): CardOp[] {
  const { iconScale, nameSizes, levelSize } = SINGLE_CHIP;
  const level = String(entry.level);
  const levelLeft = box.x + box.w - CHIP_PAD - 8 - measure(level, levelSize);
  const wordLeft = levelLeft - measure(LEVEL_WORD, SMALL) - 8;
  const levelTop = box.y + (box.h - capHeight(levelSize)) / 2;
  const textLeft = box.x + CHIP_PAD + 12 * iconScale + CHIP_PAD;
  const name = fittedText(entry.name, { sizes: nameSizes, width: wordLeft - textLeft - GAP, lines: 1, measure });
  return [
    ...chipPanel(entry, box),
    chipIcon(entry, box, iconScale),
    textAt(name.lines[0], textLeft, box.y + (box.h - capHeight(name.size)) / 2, name.size, 'text'),
    textAt(LEVEL_WORD, wordLeft, levelTop + capHeight(levelSize) - capHeight(SMALL), SMALL, 'text-muted'),
    textAt(level, levelLeft, levelTop, levelSize, levelColor(entry)),
  ];
}

const NAME_TO_LEVEL = 12;

function namedChipText(box: Pick<Box, 'x' | 'w'>): { left: number; width: number } {
  const left = box.x + CHIP_PAD + 12 * NAMED_CHIP.iconScale + 12;
  return { left, width: box.x + box.w - 8 - left };
}

function sharedNameSize(entries: readonly ShareCardLevelUp[], width: number, measure: MeasureText): number {
  const sizes = entries.map(
    ({ name }) => fittedText(name, { sizes: NAMED_CHIP.nameSizes, width, lines: 1, measure }).size,
  );
  return Math.min(...sizes);
}

function namedChip(entry: ShareCardLevelUp, box: Box, measure: MeasureText, nameSize: number): CardOp[] {
  const { iconScale, levelSize } = NAMED_CHIP;
  const { left, width } = namedChipText(box);
  const name = fittedText(entry.name, { sizes: [nameSize], width, lines: 1, measure });
  const top = box.y + (box.h - capHeight(nameSize) - NAME_TO_LEVEL - capHeight(levelSize)) / 2;
  return [
    ...chipPanel(entry, box),
    chipIcon(entry, box, iconScale),
    textAt(name.lines[0], left, top, nameSize, 'text'),
    textAt(String(entry.level), left, top + capHeight(nameSize) + NAME_TO_LEVEL, levelSize, levelColor(entry)),
  ];
}

function shortChip(entry: ShareCardLevelUp, box: Box, measure: MeasureText): CardOp[] {
  const { iconScale, levelSize } = SHORT_CHIP;
  const iconRight = box.x + CHIP_PAD + 12 * iconScale;
  const level = String(entry.level);
  const room = box.x + box.w - 8 - iconRight;
  return [
    ...chipPanel(entry, box),
    chipIcon(entry, box, iconScale),
    textAt(
      level,
      iconRight + (room - measure(level, levelSize)) / 2,
      box.y + (box.h - capHeight(levelSize)) / 2,
      levelSize,
      levelColor(entry),
    ),
  ];
}

function levelUpBlock(levelUps: readonly ShareCardLevelUp[], measure: MeasureText): Block | null {
  const shown = levelUps.slice(0, MOST_CHIPS);
  if (shown.length === 0) return null;
  const columns = CHIP_COLUMNS[shown.length] ?? 1;
  const [chip, height] =
    shown.length === 1
      ? [singleChip, SINGLE_CHIP.height]
      : shown.length <= NAMED_CHIPS_UP_TO
        ? [namedChip, NAMED_CHIP.height]
        : [shortChip, SHORT_CHIP.height];
  const width = Math.floor((CONTENT.w - (columns - 1) * GAP) / columns);
  const rows = Math.ceil(shown.length / columns);
  const nameSize = sharedNameSize(shown, namedChipText({ x: 0, w: width }).width, measure);
  return {
    height: rows * height + (rows - 1) * GAP,
    draw: (y) =>
      shown.flatMap((entry, index) => {
        const row = Math.floor(index / columns);
        const inRow = Math.min(columns, shown.length - row * columns);
        const indent = Math.floor((CONTENT.w - inRow * width - (inRow - 1) * GAP) / 2);
        const x = CONTENT.x + indent + (index % columns) * (width + GAP);
        return chip(entry, { x, y: y + row * (height + GAP), w: width, h: height }, measure, nameSize);
      }),
  };
}

const TILE_PAD = 20;
const NAME_SIZES = [56, 48, 40, 32];
const RECORD_TILE = { height: 172, slot: 132, iconScale: 9 };
const RECORD_VALUE_SIZES = [72, 64, 56, 48, 40];
const PREVIOUS_GAP = 20;
const DROP_TILE = { height: 132, slot: 96, iconScale: 7 };

function recordBlock({ record }: ShareCardModel, measure: MeasureText): Block | null {
  if (record === null) return null;
  const { height, slot, iconScale } = RECORD_TILE;
  const textLeft = CONTENT.x + TILE_PAD + slot + TILE_PAD;
  const right = CONTENT.x + CONTENT.w - TILE_PAD;
  const width = right - textLeft;
  const others = record.others === 0 ? null : `+${record.others} more`;
  const label = 'Best record';
  const previousWidth = measure(record.previous, SMALL) + PREVIOUS_GAP;
  const beside = fittedText(record.value, {
    sizes: RECORD_VALUE_SIZES,
    width: width - previousWidth,
    lines: 1,
    measure,
  });
  const showsPrevious = beside.lines[0] === record.value;
  const value = showsPrevious
    ? beside
    : fittedText(record.value, { sizes: [...RECORD_VALUE_SIZES, SMALL], width, lines: 1, measure });
  const name = fittedText(record.exercise, { sizes: NAME_SIZES, width, lines: 1, measure });
  const textHeight = capHeight(SMALL) + capHeight(name.size) + capHeight(value.size);
  const between = Math.floor((height - 2 * TILE_PAD - textHeight) / 2);
  return {
    height,
    draw: (y) => {
      const nameTop = y + TILE_PAD + capHeight(SMALL) + between;
      const valueBottom = y + height - TILE_PAD;
      return [
        ...panel({ x: CONTENT.x, y, w: CONTENT.w, h: height }),
        ...iconSlot(TROPHY, CONTENT.x + TILE_PAD, y + TILE_PAD, slot, iconScale, 'accent-dark'),
        textAt(label, textLeft, y + TILE_PAD, SMALL, 'text-muted'),
        ...(others === null ? [] : [textAt(others, right - measure(others, SMALL), y + TILE_PAD, SMALL, 'text-muted')]),
        textAt(name.lines[0], textLeft, nameTop, name.size, 'text'),
        textAt(value.lines[0], textLeft, valueBottom - capHeight(value.size), value.size, 'accent'),
        ...(showsPrevious
          ? [
              textAt(
                record.previous,
                textLeft + measure(value.lines[0], value.size) + PREVIOUS_GAP,
                valueBottom - capHeight(SMALL),
                SMALL,
                'text-muted',
              ),
            ]
          : []),
      ];
    },
  };
}

const RARITY_COLORS: Record<ItemRarity, CardColor> = {
  common: 'text-muted',
  uncommon: 'xp',
  rare: 'rare',
  legendary: 'accent',
};

function dropBlock({ drop }: ShareCardModel, measure: MeasureText): Block | null {
  if (drop === null) return null;
  const { height, slot, iconScale } = DROP_TILE;
  const color = RARITY_COLORS[drop.rarity];
  const textLeft = CONTENT.x + 18 + slot + TILE_PAD;
  const name = fittedText(drop.name, {
    sizes: NAME_SIZES,
    width: CONTENT.x + CONTENT.w - TILE_PAD - textLeft,
    lines: 1,
    measure,
  });
  return {
    height,
    draw: (y) => {
      const top = y + Math.floor((height - capHeight(SMALL) - GAP - capHeight(name.size)) / 2);
      return [
        ...panel({ x: CONTENT.x, y, w: CONTENT.w, h: height }, drop.rarity === 'legendary' ? HONOURED : {}),
        ...iconSlot(itemSprite(drop.icon, drop.color), CONTENT.x + 18, y + 18, slot, iconScale, color),
        textAt(drop.label, textLeft, top, SMALL, color),
        textAt(name.lines[0], textLeft, top + capHeight(SMALL) + GAP, name.size, 'text'),
      ];
    },
  };
}

export function shareCardLayout(model: ShareCardModel, measure: MeasureText): CardOp[] {
  const blocks = [
    hero(model, measure),
    levelUpBlock(model.levelUps, measure),
    recordBlock(model, measure),
    dropBlock(model, measure),
  ].filter((block) => block !== null);
  const blocksHeight =
    HERO_GAP + blocks.reduce((sum, block) => sum + block.height, 0) + (blocks.length - 1) * GAP + BOTTOM_PAD;
  const sceneRoom = INNER.bottom - SCENE_TOP - RULE - blocksHeight;
  const scale = Math.max(SMALLEST_SCENE_SCALE, Math.min(LARGEST_SCENE_SCALE, Math.floor(sceneRoom / SCENE_ROWS)));
  const spare = Math.max(0, sceneRoom - scale * SCENE_ROWS);
  const extraGap = Math.floor(spare / (blocks.length + 1));
  let y = SCENE_TOP + scale * SCENE_ROWS + RULE + HERO_GAP + extraGap;
  const drawn = blocks.flatMap((block) => {
    const ops = block.draw(y);
    y += block.height + GAP + extraGap;
    return ops;
  });
  return [...backdrop(model.mood), ...header(model, measure), ...gymScene(model, scale), ...drawn];
}

const CARD_WORDS = [BRAND, XP_UNIT, LEVEL_WORD, 'Best record', '+0123456789 more', '…'];

export function shareCardText({ date, duration, headline, xp, levelUps, record, drop }: ShareCardModel): string {
  return [
    ...CARD_WORDS,
    date,
    duration,
    headline,
    xp,
    ...levelUps.map(({ name }) => name),
    record?.exercise,
    record?.value,
    record?.previous,
    drop?.label,
    drop?.name,
  ].join(' ');
}
