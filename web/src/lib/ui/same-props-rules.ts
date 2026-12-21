import { replaceEqualDeep } from '@tanstack/react-query';

function sameValue(previous: unknown, next: unknown): boolean {
  return Object.is(previous, next) || Object.is(replaceEqualDeep(previous, next), previous);
}

export function sameProps<Props extends object>(previous: Props, next: Props): boolean {
  const names = Object.keys(next) as (keyof Props)[];
  return names.length === Object.keys(previous).length && names.every((name) => sameValue(previous[name], next[name]));
}
