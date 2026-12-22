# Stores

**Parent context:** `../AGENTS.md`
**Generated:** 2026-10-01 · **Updated:** 2026-10-13

## Purpose

The database access layer for the Edge Functions. Each module wraps the SQL for one concern (sessions, replay history, records, strength cache, loot, feed events, catalog, gear, challenges, rebuild listing) and maps between Postgres rows and the pure types in `../domain/`. Stores never decide game rules: they load rows, call domain functions and write the results back.

## Map

- `replay.ts`: the intent-level operations the handlers call (`deriveNewSession`, `deriveEditedSession`, `deleteSessionAndRederive`, `rebuildDerivedState`). All run the private `replayFrom`, which loads the session suffix, catalog and prior state, calls the domain `replayHistory`, then rewrites derived set columns, `set_skill_xp`, `user_skills`, records, the strength cache and summaries, revokes disqualified drops and syncs events. Start here for any derived-data change.
- `new-session.ts`: `storeNewSession`, the one way a new Session is stored (scored with replay, loot and quests, or history only), shared by `complete-session` and `import-activities`.
- `garmin-activities.ts`: the seen Garmin activities (`public.garmin_activities`); `deleteSessionAndRederive` marks a linked one `deleted` before the Session goes.
- `sessions.ts` (session and set rows, `lockUser`, edit writes) and `set-columns.ts` (derived, prescription snapshot and skill XP row mappers, no SQL). Input columns and set kinds come from the domain `set-codec.ts`.
- `history.ts`, `records.ts`, `strength.ts`: replay inputs and derived caches.
- `loot.ts`, `events.ts`, `gear.ts`, `challenges.ts`, `catalog.ts`, `rebuild.ts`: one concern each.
- `diaries.ts`: diary facts and title claims, for `claim-title`.
- `quests.ts`: quest definitions and progress, quest XP grants for replay, and `advanceQuestsForSession` for `complete-session`.

## Rules and gotchas

- Thin by design. Any decision (drop qualification, what counts as a PR, XP split) goes in `../domain/` behind a tested pure function.
- Every function takes an open `Transaction` first; never use the module-level `sql` from `../db.ts` here. The caller opens the transaction and calls `lockUser` first so concurrent syncs for one user serialize and all derived data commits or rolls back together.
- Stores import each other (`replay.ts` uses most of them, `loot.ts` uses `events.ts`). Do not create a cycle.
- Round trips are the main cost of a write, not SQL time: `db.ts` runs with `prepare: false`, so every parameterised statement is two round trips and `Promise.all` does not pipeline inside a transaction. A store therefore exports a `Read` (`skillXpRead`, ...) or a list of write fragments (`recordWrites`, ...), and the caller sends them as one statement with `readTogether` or `writeTogether` from `../batch.ts`. Use `readAlone` only when nothing else can travel with it.
- Statements in one `writeTogether` share a snapshot and run in no fixed order: none may read or rewrite a row another one touches. Foreign keys are checked at the end, so parent and child rows may go together.
- Derived caches go through `replaceRows`, which writes only rows that changed and deletes the missing ones. Bulk rows travel as one JSON parameter (`insertRows`), never as `tx(rows)`: a statement binds at most 65,534 values, which a few years of `set_skill_xp` rows exceed. JSON rejects half a surrogate pair, which a text parameter silently replaced, so client text that travels this way needs a guard like `storableSnapshot`'s.
- Read a user's set history from `sessions` through `setsOfSession` (a lateral lookup behind `offset 0`), not with a plain join. Right after a bulk write the statistics are stale, and a plain join with `user_id` on both sides then scans the user's whole `sets` index once per session: 10 s for 2,000 sessions. Without `user_id` on `sets` it may scan every user's sets instead.
- Postgres returns `numeric` and `bigint` as strings: convert with `Number(...)` or `nullableNumber`; timestamps through `isoTimestamp`. Keep snake_case to camelCase mapping inside the store.
- Pass arrays as `${ids as string[]}::uuid[]` with `= any(...)`.
- SQL strings have no compile-time check against the schema. Names must match `supabase/migrations/`; a new column means a new migration, then `make reset`.
- `sets.xp_awarded` is base XP before the gear bonus, while `set_skill_xp` includes the bonus. So with gear, a set's `xp_awarded` no longer equals its `set_skill_xp` sum. Skill sums (`user_skills`, prior sums, hiscores) read `set_skill_xp`.
- Replay reads gear only from the stored `sessions.gear_loadout` snapshot, never from `user_loadout`, and always writes `gearBonusBySkill` into the summary (`{}` when none) so an edit cannot keep a stale bonus. The challenge result and server floors are also stored in the summary.
- Hold sets are stored as `weight_kg` and `effective_load_kg` with `duration_s` or `distance_m` and null `reps`. The domain `decodeStoredSet` tells rows apart with the same rules as the `set_is_lift_cardio_or_hold` check and throws `UnknownSetKindError` on a row that fits none; select its `STORED_SET_COLUMNS` (with `${tx(...)}`, prefixed for joins) and read rows through `storedSetColumnsOf`, which converts numeric strings. Replay uses a hold's recorded effective load.
- Rebuild gate: when any session's `derived_balance_version` differs from the balance version, `replayFrom` rebuilds that user inside the same transaction (the user lock is already held) in one pass: it clears the caches, replays every session, stamps `derived_balance_version`, and still revokes drops and reports `replayedSessionIds` only from the requested session on, so the caller sees the same answer as a plain replay. One pass, not a rebuild followed by a replay, keeps the request inside the edge CPU limit. Only a failing self-heal answers `HttpError(503, 'rebuild_required')`, so a stale user is never locked out of writes. After bumping `BALANCE_VERSION`, still run `make rebuild-caches` so users who never write again are refreshed too; `listUsersToRebuild` uses the same `not history_only and derived_balance_version <> version` test (index-only scan on `sessions_by_user_derived_version`). Session writers keep `balance_version` and `derived_balance_version` in step through `insertSession` and `writeSummaries`.
- Loot needs `LOOT_SECRET` (at least 32 characters) or fails with 500 `loot_secret_missing`. Seeds come from `../loot-seeds.ts`, so rolls are reproducible per user and set.
- Anything that changes a session summary (`writeSummaries`, `refreshSummaryDrops`, `revokeDrops`) must end with `syncSessionEvents` for the affected sessions, so `public.events` matches the summaries.
- `claimChallengeRun` locks the caller's scroll row (`for update`), takes one scroll (`user_items` minus 1, `item_ledger` delta -1, reason `challenge`) and snapshots the e1RM at the session. Retired challenges or scrolls cannot be claimed.
- Postgres `23505` on a client-id constraint is mapped to an HTTP error in `../http-errors.ts`. Failures are `HttpError(status, snake_case_code)`.
- Quest XP is a grant anchored at a session key (`quest_completions.anchor_*`, no foreign key, so it outlives a deleted anchor). Replay adds grants anchored before `from` to the prior sums and passes later ones to `replayHistory`; the new-session fast path also needs no grant at or after `from`, or `user_skills` would count it twice. Only `complete-session` writes quest rows; replay, edit, delete and rebuild only read grants. The quest event has no session, so `syncSessionEvents` never prunes it, and `summary.quests` survives replays because `writeSummaries` merges.
- `loadQuests` skips a quest whose stored definition does not parse (`console.error`) instead of failing every sync; its progress rows stay untouched and `start-quest` answers 404 `quest_not_found`. Accepted gaps: a quest event's `levelUps` are frozen at completion and can disagree with the session level events after an older session syncs out of order, and a level 99 reached through quest XP shows only in the quest event (no `level_99` event).
- `StoredSet` lives in the domain `set-codec.ts`, not here, because the no-op edit check and the web history edit need it.

## Testing

- No unit tests: stores run only against real Postgres. Write the failing test in `tests/integration/` first and run it with the stack (`make test-integration`, or `npx vitest run tests/integration/replay.test.ts` after `make functions`). Test files are named after the function or concern (`replay`, `records`, `loot`, `loot-revocation`, `events`, `gear-session`, `rebuild-caches`, ...).
- Pure logic reached through a store gets its failing test in `tests/domain/` first. RLS and grants live in `supabase/tests/` and `tests/integration/rls.test.ts`.

## Manual Notes

Notes under this heading are written by humans and preserved on regeneration.
