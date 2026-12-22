import { describe, expect, it } from 'vitest';
import { LIFTER_REP_MS, lifterMoment, READY_AT_S } from '../../web/src/features/workout/rest-lifter-rules.ts';
import { adjustRest, startRest } from '../../web/src/lib/workout/rest-timer-rules.ts';

const now = Date.UTC(2026, 9, 2, 18, 0, 0);
const seconds = (count: number) => count * 1000;
const timer = startRest(now, 90, 'set-1');

describe('lifterMoment', () => {
  it('finishes the rep when the set is done, then sits down', () => {
    expect(lifterMoment(timer, now)).toBe('rep');
    expect(lifterMoment(timer, now + LIFTER_REP_MS - 1)).toBe('rep');
    expect(lifterMoment(timer, now + LIFTER_REP_MS)).toBe('sitting');
  });

  it('stands up for the last seconds and stays up once the rest is over', () => {
    expect(lifterMoment(timer, now + seconds(90 - READY_AT_S) - 1)).toBe('sitting');
    expect(lifterMoment(timer, now + seconds(90 - READY_AT_S))).toBe('ready');
    expect(lifterMoment(timer, now + seconds(95))).toBe('ready');
  });

  it('sits down again when time is added, without another rep', () => {
    expect(lifterMoment(adjustRest(timer, 15, now + seconds(85)), now + seconds(85))).toBe('sitting');
    expect(lifterMoment(adjustRest(timer, 15, now + seconds(95)), now + seconds(95))).toBe('sitting');
  });

  it('gets ready at once for a rest shorter than the rep', () => {
    expect(lifterMoment(adjustRest(timer, -90, now + 100), now + 100)).toBe('ready');
  });
});
