import { type Page } from '@playwright/test';
import {
  logBench,
  openHistory,
  openLatestWorkout,
  openLoot,
  openTab,
  register,
  setRow,
  uniqueUsername,
} from './support/app.ts';
import { activeDropsOfLatestSession } from './support/db.ts';
import { sharesOf, stubShareSheet } from './support/device.ts';
import { expect, test } from './support/fixtures.ts';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];
const FEWEST_PICTURE_BYTES = 10_000;
const REVEAL_AND_DRAWING_TIMEOUT_MS = 15_000;

function sharePanel(page: Page) {
  return page.getByRole('region', { name: 'Share' });
}

function picture(page: Page) {
  return sharePanel(page).getByRole('img', { name: /^Picture of your workout: / });
}

function shareButton(page: Page) {
  return sharePanel(page).getByRole('button', { name: 'Share workout' });
}

async function waitForPicture(page: Page) {
  await expect(shareButton(page)).toBeEnabled({ timeout: REVEAL_AND_DRAWING_TIMEOUT_MS });
}

test('one tap shares a PNG of the workout, drawn before the tap, and a closed share sheet is no error', async ({
  page,
}) => {
  await stubShareSheet(page, 'is closed');
  await register(page, uniqueUsername('sc_share'));
  await logBench(page);

  await waitForPicture(page);
  await expect(picture(page)).toHaveAccessibleName(/, \+[\d,]+ XP, Chest level \d+/);
  await shareButton(page).click();

  const [shared, ...more] = await sharesOf(page);
  expect(more).toEqual([]);
  expect(shared.duringTap).toBe(true);
  expect(shared.keys).toEqual(['files']);
  expect(shared.files).toHaveLength(1);
  expect(shared.files[0].type).toBe('image/png');
  expect(shared.files[0].name).toMatch(/^gainscape-\d{4}-\d{2}-\d{2}\.png$/);
  expect(shared.files[0].size).toBeGreaterThan(FEWEST_PICTURE_BYTES);
  await expect(shareButton(page)).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Picture saved', { exact: false })).toHaveCount(0);
});

test('the picture keeps the loot secret until the chest is open', async ({ page }) => {
  const username = uniqueUsername('sc_loot');
  await stubShareSheet(page, 'shares');
  await register(page, username);
  await logBench(page);
  await openTab(page, 'Train');
  await logBench(page, 80);
  const drops = await activeDropsOfLatestSession(username);
  const showsADrop = new RegExp(`, (${drops.map(({ name }) => name.replace(/[^\w ]/g, '.')).join('|')})$`);

  await waitForPicture(page);
  await expect(picture(page)).toHaveAccessibleName(/, record Barbell Bench Press \d+RM 80 kg$/);
  await expect(picture(page)).not.toHaveAccessibleName(showsADrop);
  await expect(sharePanel(page).getByText('Open your loot to add the best drop.')).toBeVisible();

  await openLoot(page);
  await expect(picture(page)).toHaveAccessibleName(showsADrop, { timeout: 10_000 });
  await expect(sharePanel(page).getByText('Open your loot to add the best drop.')).toHaveCount(0);
  await expect(shareButton(page)).toBeEnabled();
});

test('a past workout can be shared too, but not while it has unsaved changes', async ({ page }) => {
  await stubShareSheet(page, 'shares');
  await register(page, uniqueUsername('sc_past'));
  await logBench(page);
  await openHistory(page);
  await openLatestWorkout(page);

  const makePicture = page.getByRole('button', { name: 'Share this workout' });
  await makePicture.click();
  await expect(sharePanel(page).getByRole('heading', { name: 'Share' })).toBeFocused();
  await expect(picture(page)).toHaveAccessibleName(/, \+[\d,]+ XP, Chest level \d+/);
  await shareButton(page).click();
  expect((await sharesOf(page)).flatMap(({ files }) => files.map(({ type }) => type))).toEqual(['image/png']);

  const reps = setRow(page, 1).getByRole('spinbutton', { name: /^Reps, set \d+$/ });
  await reps.fill('4');
  await expect(sharePanel(page)).toHaveCount(0);
  await expect(makePicture).toHaveCount(0);
});

test('a past workout is not shared with its old XP after a save that could not be refreshed', async ({ page }) => {
  await stubShareSheet(page, 'shares');
  await register(page, uniqueUsername('sc_stale'));
  await logBench(page);
  await openLatestWorkout(page);
  const sessionReads = /\/rest\/v1\/sessions\?/;

  await setRow(page, 1)
    .getByRole('spinbutton', { name: /^Reps, set \d+$/ })
    .fill('8');
  await page.route(sessionReads, (route) => route.abort('failed'));
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('alert')).toContainText("Saved, but couldn't refresh the workout.", { timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Share this workout' })).toHaveCount(0);

  await page.unroute(sessionReads);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Share this workout' })).toBeVisible();
});

test('a picture that cannot be drawn says so, and trying again keeps the focus in the panel', async ({ page }) => {
  await stubShareSheet(page, 'shares');
  await page.addInitScript(() => {
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      HTMLCanvasElement.prototype.toBlob = toBlob;
      callback(null);
    };
  });
  await register(page, uniqueUsername('sc_fail'));
  await logBench(page);

  await expect(sharePanel(page).getByRole('alert')).toHaveText("Couldn't draw the picture.", {
    timeout: REVEAL_AND_DRAWING_TIMEOUT_MS,
  });
  await sharePanel(page).getByRole('button', { name: 'Try again' }).click();
  await expect(shareButton(page)).toBeEnabled();
  await expect(sharePanel(page).getByRole('heading', { name: 'Share' })).toBeFocused();
});

test('a browser that cannot share files saves the picture instead', async ({ page }) => {
  await stubShareSheet(page, 'has no files');
  await register(page, uniqueUsername('sc_save'));
  await logBench(page);

  const save = sharePanel(page).getByRole('button', { name: 'Save picture' });
  await expect(save).toBeEnabled({ timeout: REVEAL_AND_DRAWING_TIMEOUT_MS });
  const downloading = page.waitForEvent('download');
  await save.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^gainscape-\d{4}-\d{2}-\d{2}\.png$/);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  expect([...Buffer.concat(chunks).subarray(0, 4)]).toEqual(PNG_SIGNATURE);
  expect(await sharesOf(page)).toEqual([]);
  await expect(page.getByRole('status').getByText('Picture saved', { exact: true })).toBeVisible();
});

test('the drawing code loads with the reveal, not with the app', async ({ page }) => {
  const drawingCode: string[] = [];
  page.on('request', (request) => {
    if (/share-card-(canvas|layout)/.test(request.url())) drawingCode.push(request.url());
  });
  await register(page, uniqueUsername('sc_lazy'));
  await expect(page.getByRole('button', { name: 'Start workout' })).toBeVisible();
  expect(drawingCode).toEqual([]);
  await logBench(page);
  await expect.poll(() => drawingCode.length, { timeout: REVEAL_AND_DRAWING_TIMEOUT_MS }).toBeGreaterThan(0);
});
