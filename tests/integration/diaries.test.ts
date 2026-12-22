import { afterAll, describe, expect, it } from 'vitest';
import {
  builtInExerciseId,
  createTestUser,
  db,
  env,
  fetchFunction,
  postFunction,
  rateLimitHits,
  seedRateLimitHits,
  type TestUser,
} from './local-stack.ts';
import { aSet, hoursAgo, payloadAt, postSession } from './session-support.ts';
import { diaryFactsSchema } from '../../web/src/lib/diaries/diary-rules.ts';

afterAll(async () => {
  await db.end();
});

async function claimTitle(user: TestUser, body: unknown) {
  return await postFunction('claim-title', user.accessToken, body);
}

async function wornTitle(userId: string): Promise<string | null> {
  const [row] = await db`select title_key from public.profiles where id = ${userId}`;
  return row.title_key;
}

async function claimedTitles(userId: string): Promise<string[]> {
  const rows = await db`select title_key from public.diary_claims where user_id = ${userId} order by title_key`;
  return rows.map((row) => row.title_key);
}

async function lifterWithBodyweight(): Promise<TestUser> {
  const user = await createTestUser();
  await db`update public.profile_private set bodyweight_kg = 80 where user_id = ${user.id}`;
  return user;
}

async function finishIronEasy(user: TestUser) {
  const [squat, bench, deadlift] = await Promise.all([
    builtInExerciseId('back_squat'),
    builtInExerciseId('barbell_bench_press'),
    builtInExerciseId('deadlift'),
  ]);
  const response = await postSession(
    user,
    payloadAt(hoursAgo(5), [aSet(squat, 0, 40), aSet(bench, 1, 40), aSet(deadlift, 2, 60)]),
  );
  expect(response.status, response.rawBody).toBe(200);
}

describe('claim-title', () => {
  it('refuses a tier with open tasks and names them', async () => {
    const user = await lifterWithBodyweight();
    const response = await claimTitle(user, { titleKey: 'iron_easy' });
    expect(response.status, response.rawBody).toBe(409);
    expect(response.body.error).toBe('diary_tasks_not_done');
    expect((response.body.details as { missing: string[] }).missing).toHaveLength(3);
    expect(await claimedTitles(user.id)).toEqual([]);
    expect(await rateLimitHits('diary_claim_hour', user.id)).toBe(0);
  });

  it('claims a finished tier once, puts the first title on and shows it on the profile', async () => {
    const user = await lifterWithBodyweight();
    await finishIronEasy(user);
    const first = await claimTitle(user, { titleKey: 'iron_easy' });
    expect(first.status, first.rawBody).toBe(200);
    expect(first.body).toEqual({ titleKey: 'iron_easy', claimedAt: expect.any(String) });
    const again = await claimTitle(user, { titleKey: 'iron_easy' });
    expect(again.body).toEqual(first.body);
    expect(await claimedTitles(user.id)).toEqual(['iron_easy']);
    expect(await rateLimitHits('diary_claim_hour', user.id)).toBe(1);
    const profile = await user.client.rpc('get_profile', { target: user.id });
    expect(profile.data.titleKey).toBe('iron_easy');
  });

  it('keeps the title you wear when you claim another', async () => {
    const user = await lifterWithBodyweight();
    await db`insert into public.diary_claims (user_id, title_key) values (${user.id}, 'road_easy')`;
    await db`update public.profiles set title_key = 'road_easy' where id = ${user.id}`;
    await finishIronEasy(user);
    expect((await claimTitle(user, { titleKey: 'iron_easy' })).status).toBe(200);
    expect(await wornTitle(user.id)).toBe('road_easy');
  });

  it('answers 404 for an unknown title and 422 for a malformed body', async () => {
    const user = await createTestUser();
    const unknown = await claimTitle(user, { titleKey: 'gone_easy' });
    expect(unknown.status, unknown.rawBody).toBe(404);
    expect(unknown.body.error).toBe('title_not_found');
    for (const body of [{}, { titleKey: 7 }, { titleKey: 'iron_easy', extra: true }])
      expect((await claimTitle(user, body)).status).toBe(422);
  });

  it('is rate limited per user', async () => {
    const user = await createTestUser();
    await seedRateLimitHits('diary_claim_hour', user.id, 60);
    const response = await claimTitle(user, { titleKey: 'iron_easy' });
    expect(response.status, response.rawBody).toBe(429);
  });

  it('refuses a caller without a session token', async () => {
    const response = await fetchFunction('claim-title', {
      method: 'POST',
      headers: { apikey: env.PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ titleKey: 'iron_easy' }),
    });
    expect(response.status).toBe(401);
  });
});

describe('diary_facts', () => {
  it('answers facts the web app can read, from the workouts the server stored', async () => {
    const user = await lifterWithBodyweight();
    await finishIronEasy(user);
    const { data, error } = await user.client.rpc('diary_facts');
    expect(error).toBeNull();
    const facts = diaryFactsSchema.parse(data);
    expect(facts.bodyweightKnown).toBe(true);
    expect(facts.counts.sessions).toBe(1);
    expect(facts.loadRatios).toContainEqual({ exercise: 'deadlift', reps: 5, ratio: 0.75 });
  });
});
