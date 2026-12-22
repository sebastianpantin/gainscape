import { describe, expect, it } from 'vitest';
import { sameProps } from '../../web/src/lib/ui/same-props-rules.ts';

const toggle = () => undefined;

describe('sameProps', () => {
  it('calls rebuilt but equal values the same, so a set row skips a render when another row changed', () => {
    expect(
      sameProps(
        { preview: { basis: 'rated', xp: 40 }, barbell: { plates: [20, 5], setup: { barKg: 20 } }, onToggle: toggle },
        { preview: { basis: 'rated', xp: 40 }, barbell: { plates: [20, 5], setup: { barKg: 20 } }, onToggle: toggle },
      ),
    ).toBe(true);
  });

  it.each<[string, object, object]>([
    ['a changed number', { xp: 40 }, { xp: 41 }],
    ['a value that turned null', { record: { reps: 5 } }, { record: null }],
    ['a longer list', { plates: [20] }, { plates: [20, 5] }],
    ['a new callback', { onToggle: toggle }, { onToggle: () => undefined }],
    ['a missing prop', { last: undefined, drop: 1 }, { drop: 1 }],
    ['a rebuilt map, which it does not look into', { sets: new Map([['a', 1]]) }, { sets: new Map([['a', 1]]) }],
  ])('sees %s', (_, previous, next) => {
    expect(sameProps(previous, next)).toBe(false);
  });
});
