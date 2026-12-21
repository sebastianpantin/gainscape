import { expect, test } from './support/fixtures.ts';
import { expectNoAxeViolations } from './support/a11y.ts';
import { logBench, openTab, register, uniqueUsername } from './support/app.ts';
import { backdateWorkoutsOf } from './support/db.ts';

test('last week comes back as a recap on Train, opens once and stays reachable from Stats', async ({ page }) => {
  const username = uniqueUsername('recap');
  await register(page, username);
  await logBench(page);
  await openTab(page, 'Train');
  await logBench(page, 70);
  await openTab(page, 'Train');
  await expect(page.getByRole('region', { name: 'This week' })).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('region', { name: 'Your week is in' })).toHaveCount(0);

  await page.goto('/collection/stats/recap/latest');
  await expect(page.getByText('No workouts that week.')).toBeVisible();
  await backdateWorkoutsOf(username, 7);
  await page.goto('/');
  await page.getByRole('region', { name: 'Your week is in' }).getByRole('link', { name: 'See your recap' }).click();

  await expect(page).toHaveTitle('Weekly recap · Gainscape');
  await expect(page.getByRole('heading', { level: 1, name: 'Weekly recap' })).toBeFocused();
  await expect(page.getByRole('region', { name: '2 workouts' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'XP by skill' }).getByText('Chest')).toBeVisible();
  await expect(page.getByRole('region', { name: /^\d+ records?$/ })).toContainText('Barbell Bench Press');
  const compare = page.getByRole('table', { name: 'That week compared with Week before' });
  await expect(compare.getByRole('row', { name: /^Volume/ })).toHaveText('Volume650 kg0 kg+650 kg');
  await expect(page.getByRole('link', { name: 'Next week' })).toHaveCount(0);
  await expectNoAxeViolations(page, 'weekly recap');

  await page.getByRole('link', { name: 'Previous week' }).click();
  await expect(page.getByText('No workouts that week.')).toBeVisible();
  await page.getByRole('link', { name: 'Next week' }).click();
  await expect(page.getByRole('region', { name: '2 workouts' })).toBeVisible();

  await page.getByRole('button', { name: '‹ Back' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Train' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'This week' })).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('region', { name: 'Your week is in' })).toHaveCount(0);

  await openTab(page, 'Collection');
  await page.getByRole('main').getByRole('link', { name: 'Stats', exact: true }).click();
  await page.getByRole('link', { name: 'See last week' }).click();
  await expect(page.getByRole('region', { name: '2 workouts' })).toBeVisible();
});

test('Not now puts the recap card away for the week', async ({ page }) => {
  const username = uniqueUsername('recap_no');
  await register(page, username);
  await logBench(page);
  await backdateWorkoutsOf(username, 7);
  await page.goto('/');

  const card = page.getByRole('region', { name: 'Your week is in' });
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('region', { name: 'This week' })).toHaveAttribute('aria-busy', 'false');
  await expect(card).toHaveCount(0);
});
