import { xpForLevel } from '@domain/levels.ts';
import { expect, test } from './support/fixtures.ts';
import { expectNoAxeViolations } from './support/a11y.ts';
import { failRequests, restTable } from './support/network.ts';
import { recordVibrations, takeVibrations } from './support/device.ts';
import { equipGear, grantItems, setSkillXp } from './support/db.ts';
import {
  addExercise,
  chooseFromMenu,
  finishWorkout,
  logBench,
  logExercise,
  openTab,
  register,
  setRow,
  skillCard,
  uniqueUsername,
} from './support/app.ts';

const BENCH = 'Barbell Bench Press';
const LOGGED = /^Barbell Bench Press, set 1 logged, about [\d,]+ XP(?:\. Predicted Chest level \d+)?$/;

test('marking a set done drops its XP and announces it with the exercise name, again on a re-log, a new record included', async ({
  page,
}) => {
  await recordVibrations(page);
  await register(page, uniqueUsername('drop'));
  await logBench(page, 60);
  await openTab(page, 'Train');

  await page.getByRole('button', { name: 'Start workout' }).click();
  const row = setRow(await addExercise(page, 'bench', BENCH), 1);
  await row.getByRole('spinbutton', { name: /^Weight in kg, set \d+$/ }).fill('60');
  await row.getByRole('spinbutton', { name: /^Reps, set \d+$/ }).fill('5');
  const announcement = page.getByRole('status').filter({ hasText: 'logged' });
  await takeVibrations(page);

  const done = row.getByRole('button', { name: 'Done set 1' });
  await expect(done).toHaveAttribute('aria-pressed', 'false');
  await expect(announcement).toHaveCount(0);

  await done.click();
  await expect(done).toHaveAttribute('aria-pressed', 'true');
  await expect(announcement).toHaveText(LOGGED);
  expect(await takeVibrations(page)).toEqual([[12]]);
  await expectNoAxeViolations(page, 'workout after a set is logged');

  const firstAnnouncement = await announcement.locator('span').elementHandle();
  await done.click();
  await expect(done).toHaveAttribute('aria-pressed', 'false');
  await done.click();
  await expect(done).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => firstAnnouncement?.evaluate((node) => node.isConnected)).toBe(false);
  await expect(announcement).toHaveText(LOGGED);
  expect(await takeVibrations(page)).toEqual([[12]]);

  await done.click();
  await row.getByRole('spinbutton', { name: /^Weight in kg, set \d+$/ }).fill('70');
  await done.click();
  await expect(announcement).toHaveText(
    /^Barbell Bench Press, set 1 logged, about [\d,]+ XP\. Predicted new 5 rep max, \+10 kg on your best(?:\. Predicted Chest level \d+)?$/,
  );
  await expect(row).toHaveClass(/\brecord-landed\b/);
  await expect(row.locator('.record-drop')).toHaveText('+10 kg');
  await expect(row.getByRole('img', { name: 'Predicted new 5 rep max, +10 kg on your best' })).toHaveText(
    'New 5RM! +10 kg',
  );
  await expect(row).not.toHaveClass(/\brecord-landed\b/);
  expect(await takeVibrations(page)).toEqual([[40, 40, 60]]);
});

test('the tracker above Finish counts to the next level of the skill the last set trained, also after a reload', async ({
  page,
}) => {
  const username = uniqueUsername('track');
  await register(page, username);
  await logBench(page, 60);
  await setSkillXp(username, 'chest', xpForLevel(60) - 1);
  await openTab(page, 'Train');
  await page.reload();
  await page.getByRole('button', { name: 'Start workout' }).click();
  const bench = await addExercise(page, 'bench', BENCH);
  await bench.getByRole('button', { name: '+ Add set' }).click();
  await expect(page.getByText(/^\d+:\d\d · 0 sets done$/)).toBeVisible();

  const announcement = page.getByRole('status').filter({ hasText: 'logged' });
  await bench.getByRole('button', { name: 'Done set 1' }).click();
  await expect(announcement).toHaveText(
    /^Barbell Bench Press, set 1 logged, about [\d,]+ XP\. Predicted Chest level 60$/,
  );
  const tracker = page.getByText(/^Chest ~60 ~[\d,]+ XP to 61$/);
  await expect(tracker).toBeVisible();
  const afterOneSet = await tracker.textContent();

  await bench.getByRole('button', { name: 'Done set 2' }).click();
  await expect(announcement).toHaveText(/^Barbell Bench Press, set 2 logged, about [\d,]+ XP$/);
  await expect(tracker).not.toHaveText(afterOneSet!);
  await bench.getByRole('button', { name: 'Done set 2' }).click();
  await expect(tracker).toHaveText(afterOneSet!);
  await page.reload();
  await expect(tracker).toHaveText(afterOneSet!);

  await bench.getByRole('button', { name: 'Done set 1' }).click();
  await expect(tracker).toHaveCount(0);
});

test('the tracker counts to the level the saved workout reaches, the bonus of worn gear and a superset included', async ({
  page,
}) => {
  const username = uniqueUsername('trackgear');
  await register(page, username);
  await setSkillXp(username, 'chest', xpForLevel(60));
  await grantItems(username, { ascendant_gloves: 1 });
  await equipGear(username, 'ascendant_gloves');
  await page.reload();
  await page.getByRole('button', { name: 'Start workout' }).click();
  await logExercise(page, 'overhead', 'Overhead Press', [{ weightKg: 40, reps: 7 }]);
  await logExercise(page, 'bench', BENCH, [
    { weightKg: 60, reps: 9 },
    { weightKg: 62.5, reps: 7 },
  ]);
  await chooseFromMenu(page, 'Overhead Press', 'Superset with next');
  const tracker = page.getByText(/^Chest 60 ~[\d,]+ XP to 61$/);
  await expect(tracker).toBeVisible();
  const predicted = (await tracker.textContent())!.replace('Chest 60 ~', '');
  await finishWorkout(page);
  await openTab(page, 'Skills');
  await expect(skillCard(page, 'Chest')).toContainText(predicted);
});

test('without a standing the tracker shows the XP the skill gained', async ({ page }) => {
  await failRequests(page, restTable('user_skills'), 'GET');
  await register(page, uniqueUsername('nostand'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  const bench = await addExercise(page, 'bench', BENCH);
  await bench.getByRole('button', { name: 'Done set 1' }).click();
  await expect(page.getByText(/^Chest \+~[\d,]+ XP$/)).toBeVisible();
});

test('the XP of a set flies from its Done button to the tracker', async ({ page }) => {
  await register(page, uniqueUsername('flight'));
  await page.getByRole('button', { name: 'Start workout' }).click();
  const bench = await addExercise(page, 'bench', BENCH);
  await page.clock.install();
  const done = bench.getByRole('button', { name: 'Done set 1' });
  await done.click();
  const topAt = (progressMs: number) =>
    page.locator('.xp-flight').evaluate((flight, currentTime) => {
      for (const animation of flight.getAnimations()) {
        animation.pause();
        animation.currentTime = currentTime;
      }
      return flight.getBoundingClientRect().top;
    }, progressMs);
  const doneTop = (await done.boundingBox())!.y;
  expect(Math.abs((await topAt(250)) - doneTop)).toBeLessThan(4);
  const tracker = (await page.locator('.xp-tracker').boundingBox())!;
  expect(Math.abs((await topAt(630)) - tracker.y)).toBeLessThan(12);
});
