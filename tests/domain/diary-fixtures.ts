import { type DiaryFacts } from '@domain/index.ts';

const SKILLS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core', 'grip', 'endurance', 'agility', 'mobility'];

export function diaryFacts(
  changes: Partial<Omit<DiaryFacts, 'counts'>> & { counts?: Partial<DiaryFacts['counts']> } = {},
): DiaryFacts {
  return {
    bodyweightKnown: true,
    loadRatios: [],
    mostReps: {},
    longestHoldS: {},
    longestDistanceM: {},
    skillXp: Object.fromEntries(SKILLS.map((skill) => [skill, 0])),
    gearTiers: [],
    programCycleWorkouts: {},
    ...changes,
    counts: {
      sessions: 0,
      trainingWeeks: 0,
      cardioSessions: 0,
      records: 0,
      challengesPassed: 0,
      questPoints: 0,
      pets: 0,
      programWorkouts: 0,
      ...changes.counts,
    },
  };
}
