# claim-title

**Parent context:** `../AGENTS.md`
**Generated:** 2026-12-22 · **Updated:** 2026-12-22

## Purpose

POST endpoint that claims the title of a finished diary tier for the caller by inserting a `diary_claims` row.

## Map

- `index.ts`: strict `{ titleKey }` (`<diary>_<tier>`), bucket `diary_claim_hour`. `deno.json`, `deno.lock` (never hand-edit).

## Rules and gotchas

- Order of checks: 404 `title_not_found`, then an already claimed title answers with 200 before the rate limit, so a retry is free. Only then the rate limit and 409 `diary_tasks_not_done` with `{ missing }` (task texts) from the domain `missingDiaryTasks`.
- Facts are read under the user lock, so a sync that runs at the same moment is either counted whole or not at all.
- The first claimed title is worn at once. After that the client changes `profiles.title_key` itself; its foreign key to `diary_claims` is what keeps an unclaimed title off a profile.

## Testing

`tests/integration/diaries.test.ts` (stack), `supabase/tests/46_achievement_diaries.test.sql`.

## Manual Notes

Notes under this heading are written by humans and preserved on regeneration.
