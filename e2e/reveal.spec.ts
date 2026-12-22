import { type Page } from '@playwright/test';
import { recordVibrations, vibrations } from './support/device.ts';
import { expect, test } from './support/fixtures.ts';
import { logBench, logExercise, openTab, register, uniqueUsername } from './support/app.ts';

const LEVEL_UP_VIBRATION = [40, 50, 40, 50, 140];

type GainBarLog = { gainBarLabels: string[] };

async function recordGainBarLabels(page: Page): Promise<void> {
  await page.evaluate(() => {
    const log = window as unknown as GainBarLog;
    log.gainBarLabels = [];
    const record = () => {
      const label = document.querySelector('.reveal-list [role="img"]')?.getAttribute('aria-label');
      if (label && log.gainBarLabels.at(-1) !== label) log.gainBarLabels.push(label);
    };
    new MutationObserver(record).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-label'],
    });
  });
}

function skipButton(page: Page) {
  return page.getByRole('button', { name: 'Skip', exact: true });
}

async function skipAsSoonAsTheRevealShows(page: Page, how: 'Skip button' | 'Escape'): Promise<void> {
  await page.evaluate((skipBy) => {
    const observer = new MutationObserver(() => {
      const skip = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Skip');
      if (!skip) return;
      observer.disconnect();
      if (skipBy === 'Skip button') {
        skip.focus();
        skip.click();
      } else setTimeout(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), 50);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }, how);
}

async function expectChoreographySkipped(page: Page): Promise<void> {
  await expect(skipButton(page)).toHaveCount(0);
  const animationNames = await page
    .locator('.rise, .pop, .gain-added')
    .evaluateAll((elements) => elements.map((element) => getComputedStyle(element).animationName));
  expect(animationNames.length).toBeGreaterThan(0);
  expect(animationNames.every((name) => name === 'none')).toBe(true);
}

test('skipping jumps the reveal to its end without the level-up cue, and a played reveal cues it', async ({ page }) => {
  await recordVibrations(page);
  await page.clock.install();
  await register(page, uniqueUsername('rv_cue'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 100, reps: 5 }]);
  await logExercise(page, 'pull-up', 'Pull-up', [{ reps: 12 }]);
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await page.getByLabel('Bodyweight (kg)').fill('80');
  await skipAsSoonAsTheRevealShows(page, 'Skip button');
  await page.getByRole('button', { name: 'Save and finish workout' }).click();
  await expect(page.getByRole('heading', { name: 'Level up!' })).toBeVisible();

  await expectChoreographySkipped(page);
  await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeFocused();
  await page.clock.runFor(3000);
  expect(await vibrations(page)).not.toContainEqual(LEVEL_UP_VIBRATION);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Level up!' })).toBeVisible();
  await expect.poll(() => vibrations(page)).toEqual([LEVEL_UP_VIBRATION]);
  await expect(skipButton(page)).toHaveCount(0);
});

test('level ups take over the screen on one summary card until it ends or a tap, and reduced motion leaves it out', async ({
  page,
}) => {
  await register(page, uniqueUsername('rv_takeover'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 100, reps: 5 }]);
  await page.getByRole('button', { name: 'Finish workout' }).click();

  const takeover = page.locator('.level-up-takeover');
  await expect(takeover).toHaveAttribute('aria-hidden', 'true');
  await expect(takeover.locator('.takeover-card')).toHaveCount(1);
  const summarised = takeover.locator('.takeover-list li');
  await expect(takeover.locator('.takeover-kicker')).toHaveText(/^\d+ level ups!$/);
  const levelUpCount = await summarised.count();
  expect(levelUpCount).toBeGreaterThan(1);
  await expect(takeover.locator('.takeover-kicker')).toHaveText(`${levelUpCount} level ups!`);
  await expect(takeover).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByRole('list', { name: 'Level ups', exact: true }).getByRole('listitem')).toHaveCount(
    levelUpCount,
  );

  await page.reload();
  await expect(takeover).toHaveCount(1);
  await page.evaluate(() => document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await expect(takeover).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Level up!' })).toBeVisible();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Level up!' })).toBeVisible();
  await expect(takeover).toHaveCount(0);
});

test('starting a scroll keeps the reveal playing, a tap skips it, and its lists have headings', async ({ page }) => {
  await page.clock.install();
  await register(page, uniqueUsername('rv_scroll'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 100, reps: 5 }]);
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await expect(skipButton(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'XP gained', exact: true })).toBeVisible();

  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await expect(skipButton(page)).toBeVisible();
  await page.evaluate(() => document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await expect(skipButton(page)).toHaveCount(0);
});

test('loot waits for its own tap after Escape skips the reveal, also under reduced motion, and the keyboard can open it', async ({
  page,
}) => {
  await register(page, uniqueUsername('rv_loot'));
  await logBench(page);
  await openTab(page, 'Train');
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 80, reps: 5 }]);
  await skipAsSoonAsTheRevealShows(page, 'Escape');
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeVisible();

  await expectChoreographySkipped(page);
  const loot = page.getByRole('region', { name: 'Loot' });
  const openLoot = loot.getByRole('button', { name: 'Open loot' });
  await expect(openLoot).toBeVisible();
  await expect(loot.getByRole('list', { name: 'Loot drops' })).toHaveCount(0);

  await openLoot.focus();
  await page.keyboard.press('Enter');
  await expect(openLoot).toHaveCount(0);
  await expect(loot.getByRole('status').getByRole('list', { name: 'Loot drops' })).toBeVisible();
  await expect(loot.getByRole('heading', { name: 'Loot' })).toBeFocused();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(openLoot).toBeVisible();
  await expect(skipButton(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await openLoot.click();
  await expect(loot.getByRole('list', { name: 'Loot drops' })).toBeVisible();
});

test('the reveal shows the XP after this workout even when the skills were loaded before it', async ({ page }) => {
  await register(page, uniqueUsername('rv_fresh'));
  await logBench(page);
  await openTab(page, 'Skills');
  await openTab(page, 'Train');
  await recordGainBarLabels(page);

  await logBench(page, 62);
  const gainBar = page.getByRole('list', { name: 'XP gained' }).getByRole('img').first();
  await expect(gainBar).toBeVisible();
  const shownAfterFinish = await page.evaluate(() => (window as unknown as GainBarLog).gainBarLabels);
  await page.reload();

  expect(shownAfterFinish).toEqual([await gainBar.getAttribute('aria-label')]);
});

test('each skill on the reveal says how much XP is left to its next level, and the duration is labelled', async ({
  page,
}) => {
  await register(page, uniqueUsername('rv_next'));
  await logBench(page);

  const gains = page.getByRole('list', { name: 'XP gained' });
  const firstGain = gains.getByRole('listitem').first();
  await expect(firstGain.getByText(/^[\d,]+ XP to level \d+$/)).toBeVisible();
  await expect(firstGain.getByRole('img')).toHaveAccessibleName(
    /^[A-Z][a-z]+: \d+% of the way to level \d+, [\d,]+ XP to go$/,
  );
  await expect(page.getByText(/^Duration (<1 min|\d+ min)$/)).toBeVisible();
});

test('the reveal ends with Done as the main action and See skills beside it', async ({ page }) => {
  await register(page, uniqueUsername('rv_done'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeVisible();

  const done = page.getByRole('link', { name: 'Done', exact: true });
  const seeSkills = page.getByRole('link', { name: 'See skills', exact: true });
  await expect(done).toHaveClass(/\bprimary\b/);
  await expect(seeSkills).not.toHaveClass(/\bprimary\b/);
  await done.click();
  await expect(page.getByRole('button', { name: 'Start workout' })).toBeVisible();
});

test('each level passed fills the bar once, the numbers tick up, and a skip leaves only the final level', async ({
  page,
}) => {
  await page.clock.install();
  await register(page, uniqueUsername('rv_roll'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 100, reps: 5 }]);
  await page.getByRole('button', { name: 'Finish workout' }).click();

  const chest = page.getByRole('list', { name: 'XP gained' }).getByRole('listitem').first();
  const rolls = chest.locator('.gain-roll');
  await expect(rolls.first()).toBeAttached();
  const shownLevels = await chest.locator('.level-tick-step').allTextContents();
  expect(shownLevels[0]).toBe('lvl 1');
  expect(shownLevels.length).toBeLessThanOrEqual(4);
  await expect(rolls).toHaveCount(shownLevels.length);

  await skipButton(page).click();
  await expect(rolls.first()).toBeHidden();
  await expect(chest.locator('.level-tick-step').first()).toBeHidden();
  await expect(chest.locator('.level-tick-final')).toHaveText(/^lvl \d+ ▲$/);
  await expectChoreographySkipped(page);
});

test('the view follows the reveal down to the chest, but never again once the lifter takes over', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await register(page, uniqueUsername('rv_follow'));
  await logBench(page);
  await openTab(page, 'Train');
  await logBench(page, 80);
  await expect(page.getByRole('button', { name: 'Open loot' })).toBeInViewport({ ratio: 1, timeout: 15_000 });

  await openTab(page, 'Train');
  await logBench(page, 100);
  await expect(skipButton(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new WheelEvent('wheel')));
  await expect(skipButton(page)).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(3_000);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('the view stops following once something else has scrolled, as a screen reader does without a touch or a key', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await register(page, uniqueUsername('rv_reader'));
  await logBench(page);
  await openTab(page, 'Train');
  await logBench(page, 80);
  await page.evaluate(
    () =>
      new Promise<void>((scrolledBack) => {
        const scrollBack = () => {
          window.scrollTo({ top: 0, behavior: 'instant' });
          scrolledBack();
        };
        window.addEventListener('scrollend', scrollBack, { once: true });
      }),
  );
  await expect(skipButton(page)).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(3_000);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('Skip has its own opaque strip, so it never sits on top of the reveal', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.clock.install();
  await register(page, uniqueUsername('rv_strip'));
  await logBench(page);
  await expect(skipButton(page)).toBeVisible();
  const strip = page.locator('.reveal-skip-dock');
  const stripBox = (await strip.boundingBox())!;
  const skipBox = (await skipButton(page).boundingBox())!;
  expect(await strip.evaluate((element) => getComputedStyle(element).backgroundColor)).toMatch(/^rgb\(/);
  expect(stripBox.width).toBe(360);
  expect(stripBox.y).toBeLessThan(skipBox.y);
  expect(stripBox.y + stripBox.height).toBeGreaterThan(skipBox.y + skipBox.height);
});

test('six level ups at once keep every skill name whole on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await register(page, uniqueUsername('rv_six'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 100, reps: 5 }]);
  await logExercise(page, 'deadlift', 'Deadlift', [
    { weightKg: 180, reps: 5 },
    { weightKg: 180, reps: 5 },
  ]);
  await page.getByRole('button', { name: 'Finish workout' }).click();
  const names = page.locator('.takeover-entry-name');
  await expect(names.nth(5)).toBeAttached();
  const cutOrWrapped = await names.evaluateAll((elements) =>
    elements
      .filter((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        return element.scrollWidth > element.clientWidth || text.getClientRects().length !== 1;
      })
      .map((element) => element.textContent),
  );
  expect(cutOrWrapped).toEqual([]);
  const cardHeight = await page.locator('.takeover-card').evaluate((card: HTMLElement) => card.offsetHeight);
  expect(cardHeight).toBeLessThan(640);
});
