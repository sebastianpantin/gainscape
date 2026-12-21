import { type Page } from '@playwright/test';

declare global {
  interface Window {
    controlMoves: string[];
  }
}

export async function recordControlMoves(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    window.controlMoves = [];
    const shownAt = new WeakMap<Element, number>();
    const look = () => {
      for (const control of document.querySelectorAll('main button, main a')) {
        const top = Math.round(control.getBoundingClientRect().top + window.scrollY);
        const before = shownAt.get(control);
        if (before !== undefined && before !== top)
          window.controlMoves.push(
            `${control.getAttribute('aria-label') ?? control.textContent} moved from ${before} to ${top}`,
          );
        shownAt.set(control, top);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  return () => page.evaluate(() => window.controlMoves);
}
