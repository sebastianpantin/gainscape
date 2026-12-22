import { type ItemTier } from './crafting.ts';

export const DIARY_TIERS = ['easy', 'medium', 'hard', 'elite'] as const;
export type DiaryTier = (typeof DIARY_TIERS)[number];

export const DIARY_COUNTS = [
  'sessions',
  'trainingWeeks',
  'cardioSessions',
  'records',
  'challengesPassed',
  'questPoints',
  'pets',
  'programWorkouts',
] as const;
export type DiaryCount = (typeof DIARY_COUNTS)[number];

export type DiaryGoal =
  | { kind: 'load_ratio'; exercise: string; reps: number; ratio: number }
  | { kind: 'reps'; exercise: string; reps: number }
  | { kind: 'hold'; exercise: string; seconds: number }
  | { kind: 'distance'; exercise: string; metres: number }
  | { kind: 'count'; count: DiaryCount; target: number }
  | { kind: 'total_level'; level: number }
  | { kind: 'every_skill'; level: number }
  | { kind: 'gear'; tier: ItemTier }
  | { kind: 'program_cycle'; template: string; workouts: number };

export interface DiaryTask {
  text: string;
  goal: DiaryGoal;
}

export interface DiaryTierDefinition {
  title: string;
  tasks: readonly DiaryTask[];
}

export interface DiaryDefinition {
  key: string;
  name: string;
  description: string;
  tiers: Readonly<Record<DiaryTier, DiaryTierDefinition>>;
}

function lift(text: string, exercise: string, reps: number, ratio: number): DiaryTask {
  return { text, goal: { kind: 'load_ratio', exercise, reps, ratio } };
}

function reps(text: string, exercise: string, target: number): DiaryTask {
  return { text, goal: { kind: 'reps', exercise, reps: target } };
}

function hold(text: string, exercise: string, seconds: number): DiaryTask {
  return { text, goal: { kind: 'hold', exercise, seconds } };
}

function distance(text: string, exercise: string, metres: number): DiaryTask {
  return { text, goal: { kind: 'distance', exercise, metres } };
}

function count(text: string, counted: DiaryCount, target: number): DiaryTask {
  return { text, goal: { kind: 'count', count: counted, target } };
}

export const DIARIES: readonly DiaryDefinition[] = [
  {
    key: 'iron',
    name: 'Iron Diary',
    description: 'The barbell, measured against your own bodyweight.',
    tiers: {
      easy: {
        title: 'Plate Apprentice',
        tasks: [
          lift('Squat half your bodyweight for 5 reps', 'back_squat', 5, 0.5),
          lift('Bench press half your bodyweight for 5 reps', 'barbell_bench_press', 5, 0.5),
          lift('Deadlift 75% of your bodyweight for 5 reps', 'deadlift', 5, 0.75),
        ],
      },
      medium: {
        title: 'Iron Regular',
        tasks: [
          lift('Squat your bodyweight for 5 reps', 'back_squat', 5, 1),
          lift('Bench press 75% of your bodyweight for 5 reps', 'barbell_bench_press', 5, 0.75),
          lift('Deadlift 1.25 times your bodyweight for 5 reps', 'deadlift', 5, 1.25),
          lift('Overhead press half your bodyweight for 5 reps', 'overhead_press', 5, 0.5),
        ],
      },
      hard: {
        title: 'Iron Veteran',
        tasks: [
          lift('Squat 1.5 times your bodyweight for 5 reps', 'back_squat', 5, 1.5),
          lift('Bench press your bodyweight for 5 reps', 'barbell_bench_press', 5, 1),
          lift('Deadlift 1.75 times your bodyweight for 5 reps', 'deadlift', 5, 1.75),
          lift('Overhead press 65% of your bodyweight for 5 reps', 'overhead_press', 5, 0.65),
        ],
      },
      elite: {
        title: 'Ironclad',
        tasks: [
          lift('Squat twice your bodyweight', 'back_squat', 1, 2),
          lift('Bench press 1.5 times your bodyweight', 'barbell_bench_press', 1, 1.5),
          lift('Deadlift 2.5 times your bodyweight', 'deadlift', 1, 2.5),
          lift('Overhead press your bodyweight', 'overhead_press', 1, 1),
        ],
      },
    },
  },
  {
    key: 'rafters',
    name: 'Rafters Diary',
    description: 'Pull, push and hang with nothing but yourself on the bar.',
    tiers: {
      easy: {
        title: 'Bar Hanger',
        tasks: [
          reps('Do 10 push-ups in one set', 'push_up', 10),
          reps('Do a pull-up', 'pull_up', 1),
          hold('Hang from the bar for 30 seconds', 'dead_hang', 30),
        ],
      },
      medium: {
        title: 'Rafter Climber',
        tasks: [
          reps('Do 25 push-ups in one set', 'push_up', 25),
          reps('Do 8 pull-ups in one set', 'pull_up', 8),
          reps('Do 10 dips in one set', 'dip', 10),
          hold('Hang from the bar for a minute', 'dead_hang', 60),
        ],
      },
      hard: {
        title: 'Gravity Skeptic',
        tasks: [
          reps('Do 50 push-ups in one set', 'push_up', 50),
          reps('Do 15 pull-ups in one set', 'pull_up', 15),
          reps('Do 20 dips in one set', 'dip', 20),
          lift('Pull up 5 times with 25% of your bodyweight added', 'weighted_pull_up', 5, 0.25),
        ],
      },
      elite: {
        title: "Gravity's Rival",
        tasks: [
          reps('Do 25 pull-ups in one set', 'pull_up', 25),
          reps('Do 5 muscle-ups in one set', 'muscle_up', 5),
          lift('Pull up once with half your bodyweight added', 'weighted_pull_up', 1, 0.5),
          hold('Hang from the bar for 2 minutes', 'dead_hang', 120),
        ],
      },
    },
  },
  {
    key: 'road',
    name: 'Road Diary',
    description: 'Distance on foot, on wheels and on the rower.',
    tiers: {
      easy: {
        title: 'Road Walker',
        tasks: [
          distance('Run 2 km in one go', 'running', 2_000),
          count('Do cardio in 5 workouts', 'cardioSessions', 5),
        ],
      },
      medium: {
        title: 'Pavement Pounder',
        tasks: [
          distance('Run 5 km in one go', 'running', 5_000),
          distance('Cycle 20 km in one go', 'cycling', 20_000),
          count('Do cardio in 20 workouts', 'cardioSessions', 20),
        ],
      },
      hard: {
        title: 'Long Hauler',
        tasks: [
          distance('Run 10 km in one go', 'running', 10_000),
          distance('Cycle 50 km in one go', 'cycling', 50_000),
          distance('Row 5 km in one go', 'rowing', 5_000),
          count('Do cardio in 50 workouts', 'cardioSessions', 50),
        ],
      },
      elite: {
        title: 'Horizon Chaser',
        tasks: [
          distance('Run a half marathon, 21.1 km', 'running', 21_097),
          distance('Cycle 100 km in one go', 'cycling', 100_000),
          distance('Row 10 km in one go', 'rowing', 10_000),
          count('Do cardio in 100 workouts', 'cardioSessions', 100),
        ],
      },
    },
  },
  {
    key: 'adventure',
    name: "Adventurer's Diary",
    description: 'Show up, finish what you start and bring back loot.',
    tiers: {
      easy: {
        title: 'Fresh Adventurer',
        tasks: [
          count('Finish 5 workouts', 'sessions', 5),
          count('Set a record', 'records', 1),
          count('Complete a quest', 'questPoints', 1),
        ],
      },
      medium: {
        title: 'Seasoned Adventurer',
        tasks: [
          count('Finish 12 workouts of one program', 'programWorkouts', 12),
          count('Pass a scroll challenge', 'challengesPassed', 1),
          count('Earn 5 quest points', 'questPoints', 5),
          { text: 'Own a piece of Tempered gear', goal: { kind: 'gear', tier: 'tempered' } },
          { text: 'Reach total level 100', goal: { kind: 'total_level', level: 100 } },
        ],
      },
      hard: {
        title: 'Master Adventurer',
        tasks: [
          {
            text: 'Finish a 5/3/1 cycle: 12 of its 16 workouts',
            goal: { kind: 'program_cycle', template: 'five_three_one', workouts: 12 },
          },
          count('Train in 26 different weeks', 'trainingWeeks', 26),
          count('Earn 15 quest points', 'questPoints', 15),
          { text: 'Own a piece of Titan gear', goal: { kind: 'gear', tier: 'titan' } },
          { text: 'Reach total level 300', goal: { kind: 'total_level', level: 300 } },
        ],
      },
      elite: {
        title: 'Legend of the Gym',
        tasks: [
          count('Finish 200 workouts', 'sessions', 200),
          count('Pass 10 scroll challenges', 'challengesPassed', 10),
          count('Earn 25 quest points', 'questPoints', 25),
          count('Find a pet', 'pets', 1),
          { text: 'Reach level 50 in every skill', goal: { kind: 'every_skill', level: 50 } },
        ],
      },
    },
  },
];
