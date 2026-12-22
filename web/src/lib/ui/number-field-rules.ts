import { parsedDecimal, type StepDirection, steppedOnGrid, typedNumberWithin } from '../units.ts';

interface NumberFieldRange {
  lowest: number;
  highest: number;
  wholeNumber: boolean;
}

export interface TypedNumberText {
  text: string;
  value: number;
}

interface TypedNumberChange {
  commit: number | null;
  typed: TypedNumberText;
}

interface ShownNumberText {
  text: string;
  matchesValue: boolean;
}

export function typedNumberChange(text: string, value: number, range: NumberFieldRange): TypedNumberChange {
  const next = typedNumberWithin(text, range.lowest, range.highest, range.wholeNumber);
  const commit = next !== null && next !== value ? next : null;
  return { commit, typed: { text, value: commit ?? value } };
}

export function shownNumberText(typed: TypedNumberText | null, value: number): ShownNumberText {
  if (typed === null || typed.value !== value) return { text: String(value), matchesValue: true };
  return { text: typed.text, matchesValue: parsedDecimal(typed.text) === value };
}

const STEP_KEYS: Partial<Record<string, StepDirection>> = { ArrowUp: 1, ArrowDown: -1 };

export function stepDirectionForKey(key: string): StepDirection | null {
  return STEP_KEYS[key] ?? null;
}

export function steppedFieldValue(
  value: number,
  direction: StepDirection,
  step: number,
  range: NumberFieldRange,
): number {
  return steppedOnGrid(value, step, direction, range.lowest, range.highest);
}

export function enterKeyHintFor(lastInGroup: boolean): 'next' | 'done' {
  return lastInGroup ? 'done' : 'next';
}

export function fieldAfter<T>(fields: readonly T[], current: T): T | null {
  const index = fields.indexOf(current);
  if (index === -1) return null;
  return fields[index + 1] ?? null;
}

const CARET_KEYS: ReadonlySet<string> = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

export function movesTheCaret(key: string): boolean {
  return CARET_KEYS.has(key);
}
