import { type Locator, type Page, type Route } from '@playwright/test';
import { expectTouchTargets } from './support/a11y.ts';
import { expect, test } from './support/fixtures.ts';
import {
  addExercise,
  logExercise,
  logWorkout,
  openSetOptions,
  openTab,
  register,
  setRow,
  uniqueUsername,
} from './support/app.ts';

function weightOf(row: Locator): Locator {
  return row.getByRole('spinbutton', { name: /^Weight in kg, set \d+$/ });
}

function repsOf(row: Locator): Locator {
  return row.getByRole('spinbutton', { name: /^Reps, set \d+$/ });
}

async function startBenchBeforeLastSessionLoads(page: Page, prefix: string) {
  await register(page, uniqueUsername(prefix));
  await logWorkout(page, () => logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 70, reps: 5 }]));
  await openTab(page, 'Train');
  await page.reload();
  const held: Route[] = [];
  await page.route('**/rpc/recent_lift_sets*', (route) => void held.push(route));
  await page.getByRole('button', { name: 'Start workout' }).click();
  const bench = await addExercise(page, 'bench', 'Barbell Bench Press');
  const row = setRow(bench, 1);
  await expect(weightOf(row)).toHaveValue('20');
  await expect.poll(() => held.length).toBe(2);
  const lastSessionArrives = async () => {
    await Promise.all(held.map((route) => route.continue()));
    await Promise.all(held.map(async (route) => (await route.request().response())?.finished()));
    await expect(row.getByRole('button', { name: /^Last / })).toBeVisible();
  };
  return { row, lastSessionArrives };
}

test('last session arriving after a tap on the weight field never adds to the typed weight', async ({ page }) => {
  const { row, lastSessionArrives } = await startBenchBeforeLastSessionLoads(page, 'ls_tap');
  await weightOf(row).focus();
  await lastSessionArrives();
  await page.keyboard.type('60');
  await expect(weightOf(row)).toHaveValue('60');
  await weightOf(row).blur();
  await expect(weightOf(row)).toHaveValue('60');
});

test('last session never replaces a weight the lifter typed, even one equal to the starting weight', async ({
  page,
}) => {
  const { row, lastSessionArrives } = await startBenchBeforeLastSessionLoads(page, 'ls_same');
  await weightOf(row).fill('20');
  await weightOf(row).blur();
  await lastSessionArrives();
  await repsOf(row).fill('9');
  await expect(repsOf(row)).toHaveValue('9');
  await expect(weightOf(row)).toHaveValue('20');
});

test('last session still fills a first set nobody touched', async ({ page }) => {
  const { row, lastSessionArrives } = await startBenchBeforeLastSessionLoads(page, 'ls_fill');
  await lastSessionArrives();
  await expect(weightOf(row)).toHaveValue('70');
});

test('a weight far above last time asks to be checked', async ({ page }) => {
  await register(page, uniqueUsername('ls_check'));
  await logWorkout(page, () => logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]));

  await openTab(page, 'Train');
  await page.getByRole('button', { name: 'Start workout' }).click();
  const bench = await addExercise(page, 'bench', 'Barbell Bench Press');
  const first = setRow(bench, 1);
  const warning = 'Much heavier than last time (60 kg). Check the weight?';
  await weightOf(first).fill('600');
  await expect(first.getByText(warning, { exact: true })).toBeVisible();
  await expect(weightOf(first)).toHaveAccessibleDescription(warning);
  await weightOf(first).fill('65');
  await expect(first.getByText(warning, { exact: true })).toHaveCount(0);
});

test('each set compares with last session’s set and a planned set fills it in one tap', async ({ page }) => {
  await register(page, uniqueUsername('ls'));
  await logWorkout(page, () =>
    logExercise(page, 'bench', 'Barbell Bench Press', [
      { weightKg: 60, reps: 5 },
      { weightKg: 62.5, reps: 4 },
    ]),
  );

  await openTab(page, 'Train');
  await page.getByRole('button', { name: 'Start workout' }).click();
  const bench = await addExercise(page, 'bench', 'Barbell Bench Press');
  const first = setRow(bench, 1);
  const second = setRow(bench, 2);
  const third = setRow(bench, 3);
  const doneFirst = first.getByRole('button', { name: 'Done set 1' });
  await expect(doneFirst).toHaveAttribute('aria-pressed', 'false');
  await expect(first.getByRole('button', { name: 'Last time 60 kg × 5, fill set 1', exact: true })).toHaveText(
    'Last 60×5',
  );
  await expectTouchTargets(page, ['li.set-row button.last-set']);
  await doneFirst.click();
  await expect(first.getByRole('img', { name: 'Same as last time', exact: true })).toHaveText('= last');
  await bench.getByRole('button', { name: '+ Add set' }).click();
  await bench.getByRole('button', { name: '+ Add set' }).click();

  const repeatSecond = second.getByRole('button', { name: 'Last time 62.5 kg × 4, fill set 2', exact: true });
  await expect(repeatSecond).toHaveText('Last 62.5×4');
  await expect(third.getByRole('button', { name: /^Last time/ })).toHaveCount(0);
  await second.getByRole('button', { name: 'Done set 2' }).click();
  await expect(second.getByRole('img', { name: '2.5 kg less and 1 more rep than last time', exact: true })).toHaveText(
    '▼ −2.5 kg +1 rep',
  );
  await expect(third.getByRole('img', { name: /last time$/ })).toHaveCount(0);

  await second.getByRole('button', { name: 'Done set 2' }).click();
  await repeatSecond.click();
  await expect(weightOf(second)).toHaveValue('62.5');
  await expect(repsOf(second)).toHaveValue('4');
  await expect(second.getByRole('button', { name: 'Done set 2' })).toHaveAttribute('aria-pressed', 'false');

  await weightOf(first).fill('62.5');
  await expect(first.getByRole('img', { name: '2.5 kg more than last time', exact: true })).toHaveText('▲ +2.5 kg');

  await openSetOptions(first, 1);
  await first.getByRole('button', { name: 'Warm-up set 1', exact: true }).click();
  await expect(first.getByRole('img', { name: /last time$/ })).toHaveCount(0);
  await expect(second.getByRole('button', { name: 'Last time 60 kg × 5, fill set 2', exact: true })).toHaveText(
    'Last 60×5',
  );
});

test.describe('on a 360x740 phone', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('a rated top set offers a back-off weight on the next set that fills in one tap', async ({ page }) => {
    await register(page, uniqueUsername('bo'));
    await page.getByRole('button', { name: 'Start workout' }).click();
    const bench = await addExercise(page, 'bench', 'Barbell Bench Press');
    const first = setRow(bench, 1);
    const second = setRow(bench, 2);
    await weightOf(first).fill('100');
    await repsOf(first).fill('3');
    await first.getByRole('radio', { name: 'Near fail', exact: true }).click();
    await first.getByRole('button', { name: 'Done set 1' }).click();
    await bench.getByRole('button', { name: '+ Add set' }).click();

    const backoff = second.getByRole('button', { name: /^Back-off/ });
    await expect(backoff).toHaveAccessibleName('Back-off 95 kg × 3, fill set 2');
    await expect(backoff).toHaveText('Back-off 95 kg × 3');
    await expect(second.getByRole('button', { name: /^Last time/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    await backoff.click();
    await expect(weightOf(second)).toHaveValue('95');
    await expect(repsOf(second)).toHaveValue('3');
    await expect(second.getByRole('button', { name: /^Back-off/ })).toHaveCount(0);
    await expect(first.getByRole('button', { name: /^Back-off/ })).toHaveCount(0);
  });
});
