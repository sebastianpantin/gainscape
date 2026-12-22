import { type Page } from '@playwright/test';

type VibrationLog = { vibrations: number[][] };

export async function recordVibrations(page: Page) {
  await page.addInitScript(() => {
    const log = window as unknown as VibrationLog;
    log.vibrations = [];
    navigator.vibrate = (pattern: number | Iterable<number>) => {
      log.vibrations.push(typeof pattern === 'number' ? [pattern] : [...pattern]);
      return true;
    };
  });
}

export function vibrations(page: Page): Promise<number[][]> {
  return page.evaluate(() => [...(window as unknown as VibrationLog).vibrations]);
}

export function takeVibrations(page: Page): Promise<number[][]> {
  return page.evaluate(() => (window as unknown as VibrationLog).vibrations.splice(0));
}

export interface SharedFile {
  name: string;
  type: string;
  size: number;
}

type ShareLog = { shares: { keys: string[]; files: SharedFile[]; duringTap: boolean }[] };

export type ShareSheet = 'shares' | 'is closed' | 'fails' | 'has no files';

export async function stubShareSheet(page: Page, sheet: ShareSheet) {
  await page.addInitScript((behaviour) => {
    const log = window as unknown as ShareLog;
    log.shares = [];
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: (data?: ShareData) => behaviour !== 'has no files' || data?.files === undefined,
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: (data: ShareData) => {
        log.shares.push({
          keys: Object.keys(data),
          files: (data.files ?? []).map(({ name, type, size }) => ({ name, type, size })),
          duringTap: window.event?.type === 'click',
        });
        if (behaviour === 'is closed') return Promise.reject(new DOMException('closed', 'AbortError'));
        if (behaviour === 'fails') return Promise.reject(new DOMException('no', 'NotAllowedError'));
        return Promise.resolve();
      },
    });
  }, sheet);
}

export function sharesOf(page: Page): Promise<ShareLog['shares']> {
  return page.evaluate(() => (window as unknown as ShareLog).shares);
}
