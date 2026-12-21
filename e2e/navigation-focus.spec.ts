import { expect, test } from './support/fixtures.ts';
import { addExercise, finishWorkout, logExercise, openTab, register, uniqueUsername } from './support/app.ts';

test('opening a tab from the keyboard names the page and focuses the screen heading', async ({ page }) => {
  await register(page, uniqueUsername('nav_focus'));
  await expect(page).toHaveTitle('Train · Gainscape');

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Skills', exact: true }).focus();
  await page.keyboard.press('Enter');

  await expect(page).toHaveTitle('Skills · Gainscape');
  await expect(page.getByRole('heading', { level: 1, name: 'Skills' })).toBeFocused();

  await page.goBack();
  await expect(page).toHaveTitle('Train · Gainscape');
  await expect(page.getByRole('heading', { level: 1, name: 'Train', exact: true })).toBeFocused();
});

test('a deep link names the page without moving focus', async ({ page }) => {
  await register(page, uniqueUsername('nav_title'));

  await page.goto('/profile/settings');

  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page).toHaveTitle('Settings · Gainscape');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).not.toBeFocused();
});

test('opening a screen from a scrolled page starts it at the top', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 480 });
  await register(page, uniqueUsername('nav_scroll'));
  const tabs = page.getByRole('navigation', { name: 'Main' });
  await tabs.getByRole('link', { name: 'Skills', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Skills' })).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  await tabs.getByRole('link', { name: 'Profile', exact: true }).click();

  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('switching tabs mid-workout and back returns to the same place in the workout', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await register(page, uniqueUsername('nav_resume'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  await addExercise(page, 'squat', 'Back Squat');
  await addExercise(page, 'deadlift', 'Deadlift');
  const scrollY = () => page.evaluate(() => window.scrollY);
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(scrollY).toBe(400);

  await openTab(page, 'Skills');
  await expect(page.getByRole('heading', { level: 1, name: 'Skills' })).toBeFocused();
  expect(await scrollY()).toBe(0);

  await openTab(page, 'Train');
  await expect(page.getByRole('heading', { level: 1, name: 'Workout' })).toBeFocused();
  await expect.poll(scrollY).toBe(400);

  await openTab(page, 'Profile');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.getByRole('link', { name: /^Back to workout/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Workout' })).toBeFocused();
  await expect.poll(scrollY).toBe(400);
});

test('the Train tab starts at the top once the workout left there is finished in another tab', async ({
  newPerson,
}) => {
  const page = await newPerson();
  await page.setViewportSize({ width: 360, height: 640 });
  await register(page, uniqueUsername('nav_done'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'squat', 'Back Squat', [{ weightKg: 60, reps: 5 }]);
  await logExercise(page, 'deadlift', 'Deadlift', [{ weightKg: 60, reps: 5 }]);
  const scrollY = () => page.evaluate(() => window.scrollY);
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(scrollY).toBe(400);
  await openTab(page, 'Skills');
  await expect(page.getByRole('heading', { level: 1, name: 'Skills' })).toBeFocused();

  const otherTab = await page.context().newPage();
  await otherTab.goto('/');
  await finishWorkout(otherTab);
  await otherTab.close();

  await openTab(page, 'Train');
  await expect(page.getByRole('heading', { level: 1, name: 'Train', exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Start workout' })).toBeVisible();
  await page.waitForFunction(() => document.documentElement.scrollHeight > window.innerHeight + 200);
  expect(await scrollY()).toBe(0);
});

test('each Collection tab focuses a heading that names the tab', async ({ page }) => {
  await register(page, uniqueUsername('nav_tabs'));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Collection', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Collection: Records', exact: true })).toBeFocused();

  const collectionTabs = page.getByRole('navigation', { name: 'Collection' });
  await collectionTabs.getByRole('link', { name: 'Items' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Collection: Items', exact: true })).toBeFocused();

  await collectionTabs.getByRole('link', { name: 'History' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Collection: History', exact: true })).toBeFocused();
});

test('the first Tab on a screen lands in its content, and the tab bar comes after it', async ({ page }) => {
  await register(page, uniqueUsername('nav_order'));
  await page.goto('/profile/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

  await page.keyboard.press('Tab');

  await expect(page.getByRole('main').locator(':focus')).toHaveCount(1);
  const tabBarFollowsContent = await page.getByRole('navigation', { name: 'Main' }).evaluate((tabBar) => {
    const main = document.querySelector('main');
    return main !== null && (main.compareDocumentPosition(tabBar) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  });
  expect(tabBarFollowsContent).toBe(true);
});
