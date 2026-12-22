import { type Page } from '@playwright/test';
import { logBench, logExercise, logWorkout, register, uniqueUsername } from './support/app.ts';
import { expect, test } from './support/fixtures.ts';
import { recordControlMoves } from './support/layout.ts';
import { failRequests } from './support/network.ts';
import { followProgram, programToday } from './support/program-enrollment.ts';

const STRONGLIFTS_WEIGHTS_KG = {
  'Squat working weight (kg)': 100,
  'Bench press working weight (kg)': 60,
  'Barbell row working weight (kg)': 50,
  'Overhead press working weight (kg)': 40,
  'Deadlift working weight (kg)': 120,
};
const REPLY_DELAYS_MS: readonly [RegExp, number][] = [
  [/\/rest\/v1\/profile/, 100],
  [/\/rest\/v1\/program_(templates|enrollments)/, 400],
  [/\/rest\/v1\/rpc\/enrollment_facts/, 200],
  [/\/rest\/v1\/rpc\/weekly_goal_weeks/, 600],
  [/\/rest\/v1\/programs/, 100],
];
const OTHER_REPLY_DELAY_MS = 300;
const BEFORE_THE_LAYOUT_WAIT_ENDS_MS = 2_500;

test.use({ viewport: { width: 360, height: 640 } });

async function slowReplies(page: Page) {
  await page.route(/\/rest\/v1\//, async (route) => {
    const [, delay] = REPLY_DELAYS_MS.find(([url]) => url.test(route.request().url())) ?? [null, OTHER_REPLY_DELAY_MS];
    await new Promise((resolve) => setTimeout(resolve, delay));
    await route.fallback();
  });
}

function startWorkout(page: Page) {
  return page.getByRole('button', { name: 'Start workout', exact: true });
}

async function expectSettledTrain(page: Page) {
  await expect(startWorkout(page)).toBeVisible();
  await expect(page.getByRole('link', { name: /^Total level \d+ Combat \d+$/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'This week' })).toHaveAttribute('aria-busy', 'false');
  await page.waitForLoadState('networkidle');
}

async function forgetDevice(page: Page) {
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (!key.startsWith('sb-') && !key.startsWith('gainscape.onboarding')) localStorage.removeItem(key);
  });
}

async function forgetStanding(page: Page) {
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('gainscape.standing.')) localStorage.removeItem(key);
  });
}

for (const visit of ['first', 'later'] as const) {
  test(`nothing on Train moves while it loads for a new lifter, on the ${visit} visit of a device`, async ({
    page,
  }) => {
    await register(page, uniqueUsername('still_new'));
    await expectSettledTrain(page);
    if (visit === 'first') await forgetDevice(page);
    const moves = await recordControlMoves(page);
    await slowReplies(page);
    await page.reload();
    await expectSettledTrain(page);
    await expect(page.getByRole('link', { name: 'Set a weekly goal' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Follow a program' })).toBeVisible();
    expect(await moves()).toEqual([]);
    await expect(startWorkout(page)).toBeInViewport({ ratio: 1 });
  });

  test(`nothing on Train moves while it loads for a lifter on a program, on the ${visit} visit of a device`, async ({
    page,
  }) => {
    await register(page, uniqueUsername('still_plan'));
    await logBench(page);
    await followProgram(page, 'StrongLifts 5x5', STRONGLIFTS_WEIGHTS_KG);
    await expectSettledTrain(page);
    if (visit === 'first') await forgetDevice(page);
    const moves = await recordControlMoves(page);
    await slowReplies(page);
    await page.reload();
    await expectSettledTrain(page);
    await expect(programToday(page, 'StrongLifts 5x5')).toBeVisible();
    await expect(startWorkout(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('region', { name: 'Highlights' })).toBeVisible();
    expect(await moves()).toEqual([]);
  });
}

test('a lifter can start a workout on a new device before the server answers anything', async ({ page }) => {
  await register(page, uniqueUsername('still_stuck'));
  await expectSettledTrain(page);
  await forgetDevice(page);
  await page.route(/\/rest\/v1\//, () => undefined);
  await page.reload();
  await startWorkout(page).click({ timeout: BEFORE_THE_LAYOUT_WAIT_ENDS_MS });
  await expect(page.getByRole('heading', { level: 1, name: 'Workout', exact: true })).toBeVisible();
});

test('news that the gym grew moves nothing', async ({ page }) => {
  await register(page, uniqueUsername('still_grew'));
  await logWorkout(page, async () => {
    await logExercise(page, 'squat', 'Back Squat', [{ weightKg: 100, reps: 5 }]);
    await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 80, reps: 5 }]);
    await logExercise(page, 'deadlift', 'Deadlift', [{ weightKg: 120, reps: 5 }]);
  });
  const moves = await recordControlMoves(page);
  await forgetStanding(page);
  await slowReplies(page);
  await page.goto('/');
  await expect(page.getByText('Your gym grew: plates on the wall', { exact: true })).toBeVisible();
  await expectSettledTrain(page);
  expect(await moves()).toEqual([]);
});

test('failed cards leave no gap and hold nothing back', async ({ page }) => {
  await register(page, uniqueUsername('still_failed'));
  await expectSettledTrain(page);
  await forgetDevice(page);
  await failRequests(page, /\/rest\/v1\//, 'GET');
  await failRequests(page, /\/rest\/v1\/rpc\//);
  await page.reload();
  await expect(startWorkout(page)).toBeVisible();
  await expect(page.getByRole('main').getByText('Loading…')).toHaveCount(0);
});
