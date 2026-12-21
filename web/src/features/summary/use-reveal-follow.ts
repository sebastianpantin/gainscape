import { type RefObject, useEffect, useState } from 'react';
import { prefersReducedMotion } from '../../lib/platform/device-effects.ts';
import { followScrollPx, type FollowSection, type FollowStop } from './reveal-rules.ts';

export type FollowedSections = Partial<Record<FollowSection, HTMLElement | null>>;

const SCROLL_ROUNDING_PX = 2;
const TAKEN_OVER_BY = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;

function scrollNeededFor(section: HTMLElement): number {
  const { top, bottom } = section.getBoundingClientRect();
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(section);
  return followScrollPx({
    topPx: top,
    bottomPx: bottom,
    clearTopPx: parseFloat(scrollMarginTop),
    clearBottomPx: window.innerHeight - parseFloat(scrollMarginBottom),
  });
}

export function useRevealFollow(
  stops: readonly FollowStop[],
  sections: RefObject<FollowedSections>,
  follows: boolean,
): void {
  const [reducedMotion] = useState(prefersReducedMotion);
  const itinerary = JSON.stringify(stops);

  useEffect(() => {
    if (!follows || reducedMotion) return;
    let targetPx = 0;
    let reachedPx = 0;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const stop = () => {
      for (const timer of timers) clearTimeout(timer);
      timers = [];
      for (const taking of TAKEN_OVER_BY) window.removeEventListener(taking, handOver, { capture: true });
      window.removeEventListener('scroll', stopOnForeignScroll);
    };
    const handOver = () => {
      stop();
      if (targetPx > 0) window.scrollTo({ top: window.scrollY, behavior: 'instant' });
    };
    const stopOnForeignScroll = () => {
      if (targetPx === 0) return;
      const { scrollY } = window;
      if (scrollY < reachedPx - SCROLL_ROUNDING_PX || scrollY > targetPx + SCROLL_ROUNDING_PX) stop();
      reachedPx = scrollY;
    };
    const visit = ({ section }: FollowStop) => {
      if (targetPx === 0 && window.scrollY > 0) return stop();
      const element = sections.current[section];
      const distance = element ? scrollNeededFor(element) : 0;
      if (distance === 0) return;
      reachedPx = window.scrollY;
      targetPx = reachedPx + distance;
      window.scrollTo({ top: targetPx, behavior: 'smooth' });
    };
    timers = (JSON.parse(itinerary) as FollowStop[]).map((next) => setTimeout(() => visit(next), next.atMs));
    for (const taking of TAKEN_OVER_BY) window.addEventListener(taking, handOver, { capture: true, passive: true });
    window.addEventListener('scroll', stopOnForeignScroll, { passive: true });
    return stop;
  }, [follows, reducedMotion, itinerary, sections]);
}
