import { describe, expect, it } from 'vitest';
import { DIARY_TITLES } from '@domain/index.ts';
import { loadCatalogData } from '../../scripts/catalog/load.ts';

const catalog = loadCatalogData();
const goals = DIARY_TITLES.flatMap(({ key, definition }) => definition.tasks.map(({ goal }) => ({ key, goal })));

describe('diary tasks against the catalog', () => {
  it('names only exercises, logged in the measure each task asks for', () => {
    const exercises = new Map(catalog.exercises.map((exercise) => [exercise.key, exercise]));
    for (const { key, goal } of goals) {
      if (!('exercise' in goal)) continue;
      const exercise = exercises.get(goal.exercise);
      expect(exercise, `${key}: ${goal.exercise}`).toBeDefined();
      const isCardio = exercise?.modality === 'cardio';
      expect(isCardio, `${key}: ${goal.exercise}`).toBe(goal.kind === 'distance');
    }
  });

  it('never asks for more quest points than there are quests', () => {
    const questPoints = catalog.quests.reduce((total, quest) => total + quest.questPoints, 0);
    for (const { key, goal } of goals)
      if (goal.kind === 'count' && goal.count === 'questPoints')
        expect(goal.target, key).toBeLessThanOrEqual(questPoints);
  });
});
