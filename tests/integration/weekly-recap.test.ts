import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queryWeeklyRecap } from '../../web/src/lib/stats/weekly-recap-rules.ts';
import { weekKey } from '../../web/src/lib/ui/date-bucket-rules.ts';
import { builtInExerciseId, createTestUser, db, postFunction, type TestUser } from './local-stack.ts';
import { aSet, localDateOf, payloadAt, postSession, startsOnOneLocalDay, TIMEZONE } from './session-support.ts';

describe('weekly recap', () => {
  let owner: TestUser;
  let stranger: TestUser;
  let benchId: string;

  beforeAll(async () => {
    [owner, stranger] = await Promise.all([createTestUser(TIMEZONE), createTestUser(TIMEZONE)]);
    benchId = await builtInExerciseId('barbell_bench_press');
  });

  afterAll(async () => {
    await db.end();
  });

  function recapOf(user: TestUser, weekStart: string) {
    return queryWeeklyRecap(user.client, weekStart, new AbortController().signal);
  }

  it('reads what the server stored for the week, only kept drops, and forgets a deleted workout', async () => {
    const [baselineStart, startedAt] = startsOnOneLocalDay(2) as [Date, Date];
    await postSession(owner, payloadAt(baselineStart, [aSet(benchId, 0, 40, { reps: 5 })]));
    const localDate = localDateOf(startedAt);
    const weekStart = weekKey(localDate);
    const payload = payloadAt(startedAt, [aSet(benchId, 0, 60, { reps: 5 }), aSet(benchId, 1, 62.5, { reps: 3 })]);
    await postSession(owner, payload);
    const [stored] = await db`select summary from public.sessions where id = ${payload.id}`;
    const [item] = await db`select id, name, rarity::text, kind::text from public.items where kind = 'pet' limit 1`;
    await db`delete from public.drops where session_id = ${payload.id}`;
    const rolls = await db`select id, set_id from public.loot_rolls where session_id = ${payload.id} limit 2`;
    expect(rolls).toHaveLength(2);
    for (const [index, roll] of rolls.entries()) {
      const revokedAt = index === 0 ? null : new Date();
      await db`
        insert into public.drops
          (user_id, loot_roll_id, session_id, set_id, item_id, quantity, source, revoked_at, revoke_reason, revoked_quantity)
        values (${owner.id}, ${roll.id}, ${payload.id}, ${roll.set_id}, ${item!.id}, 1, 'regular', ${revokedAt},
          ${revokedAt && db`(enum_range(null::public.revoke_reason))[1]`}, ${revokedAt && 1})`;
    }

    const [baseline, ...sessions] = (await recapOf(owner, weekStart)).sessions;
    expect(baseline?.volume_kg).toBe(200);
    expect(sessions).toEqual([
      {
        local_date: localDate,
        history_only: false,
        xp_by_skill: stored?.summary.xpBySkill,
        volume_kg: 487.5,
        level_ups: stored?.summary.levelUps,
        prs: stored?.summary.prs,
        record_loads: Object.fromEntries(
          payload.sets
            .filter((set) => stored?.summary.prs.some((pr: { setId: string }) => pr.setId === set.id))
            .map((set) => [set.id, set.weightKg]),
        ),
        drops: [{ name: item!.name, rarity: item!.rarity, kind: item!.kind }],
      },
    ]);
    expect(sessions[0]?.prs.length).toBeGreaterThan(0);
    expect((await recapOf(stranger, weekStart)).sessions).toEqual([]);

    const removed = await postFunction('delete-session', owner.accessToken, { sessionId: payload.id });
    expect(removed.status, removed.rawBody).toBe(200);
    expect((await recapOf(owner, weekStart)).sessions).toEqual([baseline]);
  });
});
