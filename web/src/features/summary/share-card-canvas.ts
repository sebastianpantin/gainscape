import {
  CARD_COLORS,
  CARD_HEIGHT,
  CARD_WIDTH,
  type CardColor,
  type CardOp,
  capHeight,
  type MeasureText,
  shareCardLayout,
  shareCardText,
  type SpriteOp,
  type TextOp,
} from './share-card-layout.ts';
import type { ShareCardModel } from './share-card-rules.ts';

const DISPLAY_FONT = 'Silkscreen';
const FONT_PIXELS_PER_EM = 8;

type Palette = Record<CardColor, string>;

function cardPalette(): Palette {
  const styles = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    CARD_COLORS.map((name) => [name, styles.getPropertyValue(`--color-${name}`).trim()]),
  ) as Palette;
}

function fontOf(size: number): string {
  return `${size}px ${DISPLAY_FONT}, 'IBM Plex Mono', monospace`;
}

function paintSprite(context: CanvasRenderingContext2D, { sprite, x, y, scale, clip }: SpriteOp): void {
  context.save();
  if (clip) {
    context.beginPath();
    context.rect(clip.x, clip.y, clip.w, clip.h);
    context.clip();
  }
  for (const pixel of sprite.pixels) {
    context.globalAlpha = pixel.opacity ?? 1;
    context.fillStyle = pixel.fill;
    context.fillRect(x + pixel.x * scale, y + pixel.y * scale, pixel.w * scale, pixel.h * scale);
  }
  context.restore();
}

function paintText(context: CanvasRenderingContext2D, { text, x, y, size, color }: TextOp, palette: Palette): void {
  const fontPixel = size / FONT_PIXELS_PER_EM;
  const baseline = y + capHeight(size);
  context.font = fontOf(size);
  context.fillStyle = palette.bevel;
  context.fillText(text, x + fontPixel, baseline + fontPixel);
  context.fillStyle = palette[color];
  context.fillText(text, x, baseline);
}

function paint(context: CanvasRenderingContext2D, op: CardOp, palette: Palette): void {
  if (op.kind === 'sprite') return paintSprite(context, op);
  if (op.kind === 'text') return paintText(context, op, palette);
  context.globalAlpha = op.opacity ?? 1;
  context.fillStyle = palette[op.color];
  context.fillRect(op.x, op.y, op.w, op.h);
  context.globalAlpha = 1;
}

async function loadCardFonts(text: string): Promise<void> {
  await document.fonts.load(`${FONT_PIXELS_PER_EM}px ${DISPLAY_FONT}`, text).catch(() => undefined);
}

function pngOf(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The canvas gave no picture'))), 'image/png');
  });
}

export async function drawShareCard(
  canvas: HTMLCanvasElement,
  model: ShareCardModel,
  signal: AbortSignal,
): Promise<Blob> {
  await loadCardFonts(shareCardText(model));
  signal.throwIfAborted();
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No 2d canvas');
  context.textBaseline = 'alphabetic';
  context.fontKerning = 'none';
  const measure: MeasureText = (text, size) => {
    context.font = fontOf(size);
    return Math.ceil(context.measureText(text).width);
  };
  const palette = cardPalette();
  for (const op of shareCardLayout(model, measure)) paint(context, op, palette);
  return pngOf(canvas);
}
