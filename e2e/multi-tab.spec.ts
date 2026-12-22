import { type Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { finishWorkout, logExercise, muteDraftBroadcasts, register, setRow, uniqueUsername } from './support/app.ts';
import { sessionCount } from './support/db.ts';

function benchHeading(page: Page) {
  return page.getByRole('heading', { name: 'Barbell Bench Press', exact: true });
}

test('an edit in one tab shows up in the other without a reload', async ({ context, page }) => {
  await register(page, uniqueUsername('mt_a'));
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByRole('button', { name: 'Start workout' })).toBeVisible();

  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);
  await expect(benchHeading(second)).toBeVisible();
  await expect(setRow(second, 1).getByRole('spinbutton', { name: /^Reps, set \d+$/ })).toHaveValue('5');
});

test('a weight changed in one tab never mixes with the weight typed in the other', async ({ context, page }) => {
  await register(page, uniqueUsername('mt_type'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);
  const second = await context.newPage();
  await second.goto('/');
  const weightIn = (tab: Page) => setRow(tab, 1).getByRole('spinbutton', { name: /^Weight in kg, set \d+$/ });

  await weightIn(second).focus();
  await weightIn(page).fill('70');
  await expect(weightIn(second)).toHaveValue('70');
  await second.keyboard.type('80');
  await expect(weightIn(second)).toHaveValue('80');
});

test('Finish in one tab sends exactly one request and the other tab follows', async ({ context, page }) => {
  const username = uniqueUsername('mt_b');
  await register(page, username);
  const second = await context.newPage();
  await second.goto('/');
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);
  await expect(benchHeading(second)).toBeVisible();

  const completeSessionRequests: string[] = [];
  context.on('request', (request) => {
    if (request.url().includes('/functions/v1/complete-session')) completeSessionRequests.push(request.method());
  });
  let releaseRequest: () => void = () => {};
  const requestReleased = new Promise<void>((resolve) => (releaseRequest = resolve));
  await page.route('**/functions/v1/complete-session', async (route) => {
    await requestReleased;
    await route.continue();
  });

  await page.getByRole('button', { name: 'Finish workout' }).click();
  await expect(second.getByRole('heading', { name: 'Saving workout…' })).toBeVisible();
  releaseRequest();
  await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeVisible();
  await expect(second.getByText('This workout was saved in another tab.')).toBeVisible();
  expect(completeSessionRequests).toEqual(['POST']);
  await expect.poll(() => sessionCount(username)).toBe(1);
});

test('a stale edit after the other tab synced does not resurrect the draft', async ({ context, page }) => {
  const username = uniqueUsername('mt_c');
  await register(page, username);
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);

  const second = await context.newPage();
  await muteDraftBroadcasts(second);
  await second.goto('/');
  await expect(benchHeading(second)).toBeVisible();

  await finishWorkout(page);
  await expect(benchHeading(second)).toBeVisible();

  await setRow(second, 1)
    .getByRole('spinbutton', { name: /^Reps, set \d+$/ })
    .fill('7');
  await expect(second.getByText('This workout was saved in another tab.')).toBeVisible();
  await second.reload();
  await expect(second.getByRole('button', { name: 'Start workout' })).toBeVisible();
  await expect(benchHeading(second)).toHaveCount(0);
  await expect.poll(() => sessionCount(username)).toBe(1);
});

test.describe('the moment after Finish in two tabs', () => {
  const FINISH_WINDOW_MS = 5_000;
  test.use({ finishWindowMs: FINISH_WINDOW_MS });

  test('Keep training in the other tab reopens the workout in both and sends nothing', async ({ context, page }) => {
    const username = uniqueUsername('mt_kt');
    await register(page, username);
    const second = await context.newPage();
    await second.goto('/');
    await page.getByRole('button', { name: 'Start workout' }).click();
    await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);
    await expect(benchHeading(second)).toBeVisible();
    const completeSessionRequests: string[] = [];
    context.on('request', (request) => {
      if (request.url().includes('/functions/v1/complete-session')) completeSessionRequests.push(request.method());
    });

    await page.getByRole('button', { name: 'Finish workout' }).click();
    await expect(second.getByRole('button', { name: 'Save now' })).toBeVisible();
    await second.getByRole('button', { name: 'Keep training' }).click();
    await expect(benchHeading(page)).toBeVisible();
    await expect(benchHeading(second)).toBeVisible();
    const lateSend = context
      .waitForEvent('request', {
        predicate: (request) => request.url().includes('/functions/v1/complete-session'),
        timeout: FINISH_WINDOW_MS * 2,
      })
      .then(
        () => true,
        () => false,
      );
    expect(await lateSend).toBe(false);
    expect(completeSessionRequests).toEqual([]);
    expect(await sessionCount(username)).toBe(0);
  });
});
