import { type Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import {
  breakIndexedDbOpen,
  definitionOf,
  logExercise,
  readFallbackDraft,
  readSession,
  readStoredDraft,
  register,
  setIndexedDbBroken,
  signIn,
  signOut,
  uniqueUsername,
} from './support/app.ts';
import { sessionCount, sessionRow } from './support/db.ts';

const completeSession = '**/functions/v1/complete-session';
const LONGEST_RETRY_WAIT_MS = 30_000;
const LATE_REQUEST_GRACE_MS = 1_000;

test('a finished workout survives an outage and a reload', { tag: '@smoke' }, async ({ page }) => {
  const username = uniqueUsername('dr_a');
  await register(page, username);
  const { user } = await readSession(page);
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);

  let outage = true;
  await page.route(completeSession, (route) => (outage ? route.abort() : route.continue()));
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await expect(page.getByText(/Couldn't reach the server/)).toBeVisible();
  const stored = await readStoredDraft(page, user.id);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Saving workout…' })).toBeVisible();
  await expect(page.getByText(/Couldn't reach the server/)).toBeVisible();
  outage = false;
  await page.getByRole('button', { name: 'Retry now' }).click();
  await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeVisible();
  await expect.poll(() => sessionCount(username)).toBe(1);
  await expect.poll(() => sessionRow(stored!.draft!.sessionId)).not.toBeNull();
});

test('a workout waiting for the server can go back to editing', async ({ page }) => {
  const username = uniqueUsername('dr_back');
  await register(page, username);
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);

  let outage = true;
  await page.route(completeSession, (route) => (outage ? route.abort() : route.continue()));
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await expect(page.getByText(/Couldn't reach the server/)).toBeVisible();
  await page.getByRole('button', { name: 'Back to editing', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Finish workout' })).toBeVisible();

  outage = false;
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeVisible();
  await expect.poll(() => sessionCount(username)).toBe(1);
});

test('a workout the server keeps failing on stops retrying and syncs on a manual retry', async ({ page }) => {
  const username = uniqueUsername('dr_s');
  await page.clock.install();
  await register(page, username);
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);

  let serverFailing = true;
  let failedAttempts = 0;
  await page.route(completeSession, (route) => {
    if (!serverFailing || route.request().method() !== 'POST') return route.continue();
    failedAttempts += 1;
    return route.fulfill({
      status: 500,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ error: 'internal_error' }),
    });
  });
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await expect(page.getByRole('alert')).toHaveText(/The server keeps failing to save this workout\./, {
    timeout: 30_000,
  });
  const attemptsWhenStalled = failedAttempts;
  const lateRetry = page.waitForRequest(completeSession, { timeout: LATE_REQUEST_GRACE_MS }).then(
    () => true,
    () => false,
  );
  await page.clock.runFor(LONGEST_RETRY_WAIT_MS * 2);
  expect(await lateRetry).toBe(false);
  expect(failedAttempts).toBe(attemptsWhenStalled);

  serverFailing = false;
  await page.getByRole('button', { name: 'Retry now' }).click();
  await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeVisible();
  await expect.poll(() => sessionCount(username)).toBe(1);
});

test("another account's draft is kept, never sent, and restored for its owner", async ({ page }) => {
  const owner = uniqueUsername('dr_o');
  const other = uniqueUsername('dr_b');
  await register(page, owner);
  const { user } = await readSession(page);
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);
  await expect.poll(async () => (await readStoredDraft(page, user.id))?.kind).toBe('draft');
  const ownerSessionId = (await readStoredDraft(page, user.id))!.draft!.sessionId;

  const leakedRequests: string[] = [];
  page.on('request', (request) => {
    if (`${request.url()} ${request.postData() ?? ''}`.includes(ownerSessionId)) leakedRequests.push(request.url());
  });

  await signOut(page);
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();

  await register(page, other);
  const notice = page.getByText('An unsynced workout from another account is saved on this device.');
  await expect(notice).toBeVisible();

  await page.getByRole('button', { name: 'Discard it' }).click();
  const confirmation = page.getByRole('dialog', { name: "Discard the other account's workout?" });
  await expect(confirmation).toContainText('This cannot be undone.');
  await confirmation.getByRole('button', { name: 'Keep it' }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(notice).toBeVisible();
  await expect.poll(() => readStoredDraft(page, user.id)).toMatchObject({ kind: 'draft' });

  await signOut(page);
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await signIn(page, owner);
  await expect(page.getByRole('heading', { name: 'Barbell Bench Press', exact: true })).toBeVisible();
  expect(leakedRequests).toEqual([]);
});

test('a draft written while IndexedDB was unavailable moves back into IndexedDB', async ({ page }) => {
  await breakIndexedDbOpen(page);
  await register(page, uniqueUsername('dr_f'));
  const { user } = await readSession(page);

  await setIndexedDbBroken(page, true);
  await page.reload();
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);
  await expect.poll(async () => (await readFallbackDraft(page, user.id))?.kind).toBe('draft');

  await setIndexedDbBroken(page, false);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Barbell Bench Press', exact: true })).toBeVisible();
  await expect.poll(() => readFallbackDraft(page, user.id)).toBeNull();
  await expect.poll(() => readStoredDraft(page, user.id)).toMatchObject({ kind: 'draft' });
});

test('a workout started while IndexedDB was unreadable is announced and opens after the stored one', async ({
  page,
}) => {
  await breakIndexedDbOpen(page);
  await register(page, uniqueUsername('dr_g'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);

  await setIndexedDbBroken(page, true);
  await page.reload();
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'back squat', 'Back Squat', [{ weightKg: 80, reps: 5 }]);

  await setIndexedDbBroken(page, false);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Barbell Bench Press', exact: true })).toBeVisible();
  const waiting = page.getByText('Another unsynced workout is saved on this device.', { exact: false });
  await expect(waiting).toBeVisible();

  await page.getByRole('button', { name: 'Discard workout' }).click();
  await page
    .getByRole('dialog', { name: 'Discard this workout?' })
    .getByRole('button', { name: 'Discard workout' })
    .click();
  await page.getByRole('button', { name: 'Start workout' }).click();
  await expect(page.getByRole('heading', { name: 'Back Squat', exact: true })).toBeVisible();
  await expect(waiting).toHaveCount(0);
});

test('a workout the server rejects is discarded only after a confirm', async ({ page }) => {
  const username = uniqueUsername('dr_rj');
  await register(page, username);
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);
  await page.route(completeSession, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 400,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({ error: 'invalid_payload' }),
        })
      : route.continue(),
  );
  await page.getByRole('button', { name: 'Finish workout' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    "The server couldn't accept this workout. Go back to editing to check it, or discard it.",
  );

  await page.getByRole('button', { name: 'Discard workout' }).click();
  const dialog = page.getByRole('dialog', { name: 'Discard this workout?' });
  await expect(dialog).toContainText('Your logged sets will be lost.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Saving workout…' })).toBeVisible();

  await page.getByRole('button', { name: 'Discard workout' }).click();
  await dialog.getByRole('button', { name: 'Discard workout' }).click();
  await expect(page.getByRole('button', { name: 'Start workout' })).toBeVisible();
  expect(await sessionCount(username)).toBe(0);
});

test.describe('the moment after Finish', () => {
  const FINISH_WINDOW_MS = 5_000;
  test.use({ finishWindowMs: FINISH_WINDOW_MS });

  async function finishWithRequestLog(page: Page): Promise<{ finishedAt: number; sentAt: number[] }> {
    const sentAt: number[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/functions/v1/complete-session') && request.method() === 'POST')
        sentAt.push(Date.now());
    });
    await page.getByRole('button', { name: 'Start workout' }).click();
    await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);
    const finishedAt = Date.now();
    await page.getByRole('button', { name: 'Finish workout' }).click();
    return { finishedAt, sentAt };
  }

  test('Keep training reopens the workout and sends nothing', async ({ page }) => {
    const username = uniqueUsername('dr_kt');
    await register(page, username);
    const { sentAt } = await finishWithRequestLog(page);
    await expect(page.getByRole('heading', { name: 'Saving workout…' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save now' })).toBeVisible();

    await page.getByRole('button', { name: 'Keep training' }).click();
    await expect(page.getByRole('heading', { name: 'Barbell Bench Press', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finish workout' })).toBeVisible();
    const lateSend = page.waitForRequest(completeSession, { timeout: FINISH_WINDOW_MS + LATE_REQUEST_GRACE_MS }).then(
      () => true,
      () => false,
    );
    expect(await lateSend).toBe(false);
    expect(sentAt).toEqual([]);
    expect(await sessionCount(username)).toBe(0);
  });

  test('the wait counts up what was lifted, and two taps on Save now send the workout once', async ({ page }) => {
    const username = uniqueUsername('dr_dr');
    await register(page, username);
    const { sentAt } = await finishWithRequestLog(page);
    await expect(page.getByRole('img', { name: /^Character .*, lifting$/ })).toBeVisible();
    await expect(definitionOf(page, 'Sets').locator('.saving-tally-final')).toHaveText('1');
    await expect(definitionOf(page, 'Volume').locator('.saving-tally-final')).toHaveText('300 kg');
    await expect(definitionOf(page, 'XP').locator('.saving-tally-final')).toHaveText(/^~[\d,]+$/);
    await expect(page.getByRole('status').filter({ hasText: 'Saving your workout in a few seconds.' })).toHaveCount(1);

    await page.getByRole('button', { name: 'Save now' }).evaluate((saveNow: HTMLElement) => {
      saveNow.click();
      saveNow.click();
    });
    await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeVisible();
    expect(sentAt).toHaveLength(1);
    await expect.poll(() => sessionCount(username)).toBe(1);
  });

  test('a tap beside the two choices neither saves nor reopens the workout', async ({ page }) => {
    await register(page, uniqueUsername('dr_tb'));
    const { sentAt } = await finishWithRequestLog(page);
    await page.getByRole('img', { name: /^Character .*, lifting$/ }).click();
    await page.getByRole('heading', { name: 'Saving workout…' }).click();
    await expect(page.getByRole('button', { name: 'Keep training' })).toBeVisible();
    expect(sentAt).toEqual([]);
    await page.getByRole('button', { name: 'Keep training' }).click();
    await expect(page.getByRole('button', { name: 'Finish workout' })).toBeVisible();
  });

  test('the wait stays plain offline and still offers both choices', async ({ context, page }) => {
    await register(page, uniqueUsername('dr_of'));
    await page.getByRole('button', { name: 'Start workout' }).click();
    await logExercise(page, 'bench', 'Barbell Bench Press', [{ weightKg: 60, reps: 5 }]);
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Finish workout' }).click();
    await expect(page.getByRole('button', { name: 'Save now' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Keep training' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('img')).toHaveCount(0);
    await expect(page.getByText("You're offline. This workout is saved on this device", { exact: false })).toBeVisible({
      timeout: FINISH_WINDOW_MS * 2,
    });
    await expect(page.getByRole('main').getByRole('img')).toHaveCount(0);
    await context.setOffline(false);
    await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeVisible({ timeout: 30_000 });
  });

  test('Save now sends the workout at once', async ({ page }) => {
    const username = uniqueUsername('dr_sn');
    await register(page, username);
    const { finishedAt, sentAt } = await finishWithRequestLog(page);
    await page.getByRole('button', { name: 'Save now' }).click();
    await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeVisible();
    expect(sentAt).toHaveLength(1);
    expect(sentAt[0]! - finishedAt).toBeLessThan(FINISH_WINDOW_MS);
    await expect.poll(() => sessionCount(username)).toBe(1);
  });

  test('a reload during the wait sends once the rest of it has passed', async ({ page }) => {
    const username = uniqueUsername('dr_rw');
    await register(page, username);
    const { finishedAt, sentAt } = await finishWithRequestLog(page);
    await expect(page.getByRole('button', { name: 'Save now' })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Saving workout…' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Workout complete!' })).toBeVisible({
      timeout: FINISH_WINDOW_MS * 3,
    });
    expect(sentAt).toHaveLength(1);
    expect(sentAt[0]! - finishedAt).toBeGreaterThanOrEqual(FINISH_WINDOW_MS - LATE_REQUEST_GRACE_MS);
    await expect.poll(() => sessionCount(username)).toBe(1);
  });
});
