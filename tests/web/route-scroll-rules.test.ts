import { describe, expect, it } from 'vitest';
import { scrollOnArrival } from '../../web/src/lib/platform/route-scroll-rules.ts';

describe('scrollOnArrival', () => {
  const opened = {
    navigationType: 'PUSH' as const,
    resumesScreen: false,
    savedForEntry: undefined,
    savedForScreen: undefined,
  };

  it('starts a newly opened screen at the top, even one scrolled earlier', () => {
    expect(scrollOnArrival(opened)).toBe(0);
    expect(scrollOnArrival({ ...opened, savedForScreen: 834 })).toBe(0);
  });

  it('starts a screen that replaced the previous one at the top, like History after a delete', () => {
    expect(scrollOnArrival({ ...opened, navigationType: 'REPLACE', savedForScreen: 834 })).toBe(0);
  });

  it('returns Back and Forward to where that history entry was left', () => {
    expect(scrollOnArrival({ ...opened, navigationType: 'POP', savedForEntry: 4200, savedForScreen: 834 })).toBe(4200);
  });

  it('leaves Back to an entry never scrolled on this visit alone', () => {
    expect(scrollOnArrival({ ...opened, navigationType: 'POP', savedForScreen: 834 })).toBeNull();
  });

  it('returns a tab to where its screen was left', () => {
    expect(scrollOnArrival({ ...opened, resumesScreen: true, savedForScreen: 834 })).toBe(834);
  });

  it('starts a tab not opened before at the top', () => {
    expect(scrollOnArrival({ ...opened, resumesScreen: true })).toBe(0);
  });

  it('goes by the history entry when Back returns to a screen a tab once resumed', () => {
    expect(
      scrollOnArrival({ navigationType: 'POP', resumesScreen: true, savedForEntry: 120, savedForScreen: 834 }),
    ).toBe(120);
  });
});
