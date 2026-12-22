import { type Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { openTab, register, uniqueUsername } from './support/app.ts';
import { claimTitleFor, seedCompletedDiaryTier } from './support/db.ts';

const LINK_TO_CLAIM = 'Diaries, 1 title to claim';

async function openDiaries(page: Page, linkName = 'Diaries') {
  await openTab(page, 'Skills');
  await page.getByRole('link', { name: linkName, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Diaries' })).toBeVisible();
}

function wornTitle(page: Page, title: string) {
  return page.getByRole('region', { name: 'Profile', exact: true }).getByText(title, { exact: true });
}

test('finish a tier, claim its title and wear it on the profile', async ({ page }) => {
  const username = uniqueUsername('diary');
  await register(page, username);
  await seedCompletedDiaryTier(username);
  await page.reload();
  await openDiaries(page, LINK_TO_CLAIM);

  const diary = page.getByRole('region', { name: 'Iron Diary' });
  await expect(diary.getByRole('list', { name: 'Plate Apprentice tasks' })).toContainText(
    'Done Squat half your bodyweight for 5 reps',
  );
  await diary.getByRole('button', { name: 'Claim Plate Apprentice' }).click();
  await expect(page.getByRole('status').getByText('Claimed Plate Apprentice', { exact: true })).toBeVisible();
  await expect(diary).toContainText('1 of 4 titles');
  await expect(diary).toContainText('Easy: wearing');

  await openTab(page, 'Profile');
  await expect(wornTitle(page, 'Plate Apprentice')).toBeVisible();
  await openTab(page, 'Train');
  await expect(page.getByRole('img', { name: /1 diary book/ })).toBeVisible();

  await openDiaries(page);
  await diary.getByText('Plate Apprentice').first().click();
  await diary.getByRole('button', { name: 'Take off Plate Apprentice' }).click();
  await expect(diary).toContainText('Easy: claimed');
  await openTab(page, 'Profile');
  await expect(wornTitle(page, 'Plate Apprentice')).toHaveCount(0);
});

test('offline the saved diaries show and nothing can be claimed', async ({ context, page }) => {
  const username = uniqueUsername('diary_off');
  await register(page, username);
  await seedCompletedDiaryTier(username);
  await claimTitleFor(username, 'road_easy');
  await page.reload();
  await openDiaries(page, LINK_TO_CLAIM);
  await expect(page.getByRole('button', { name: 'Claim Plate Apprentice' })).toBeEnabled();

  await context.setOffline(true);
  await openDiaries(page, LINK_TO_CLAIM);
  await expect(page.getByRole('main').getByText('Offline: using your saved diaries.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Claim Plate Apprentice' })).toBeDisabled();
  await context.setOffline(false);
});

test('a lifter without a bodyweight is sent to set it', async ({ page }) => {
  await register(page, uniqueUsername('diary_bw'));
  await openDiaries(page);
  await page.getByRole('link', { name: 'Set your bodyweight' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit profile' })).toBeVisible();
});
