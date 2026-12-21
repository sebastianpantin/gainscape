import { describe, expect, it } from 'vitest';
import { latestCallbacks } from '../../web/src/lib/ui/latest-callbacks-rules.ts';

describe('latestCallbacks', () => {
  it('keeps one callback that always runs the newest version, so a skipped render never edits an old draft', () => {
    const holder = latestCallbacks({ describe: (reps: number) => `old ${reps}` });
    const { describe: held } = holder.stable;
    expect(held(5)).toBe('old 5');
    holder.replace({ describe: (reps: number) => `new ${reps}` });
    expect(held(6)).toBe('new 6');
    expect(holder.stable.describe).toBe(held);
  });
});
