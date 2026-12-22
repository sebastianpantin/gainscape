# Diaries Feature

**Parent context:** `../AGENTS.md`
**Generated:** 2026-12-22 · **Updated:** 2026-12-22

## Purpose

The achievement diaries at `/skills/diaries`, linked from the Skills tab with the number of titles to claim: four diaries, each with an easy, medium, hard and elite tier of tasks and the title the tier unlocks. A finished tier is claimed here, and a claimed title is put on or taken off here.

## Map

- `DiariesScreen.tsx`: loads `diaryFactsQuery`, `diaryClaimsQuery` and the profile, builds the page with `diaryPages`, claims and wears.
- `TitleCard.tsx`: one tier as a `<details>`.
- Decisions and text live in `../../lib/diaries/diary-rules.ts`; I/O in `../../lib/diaries/diaries.ts`; offline copies in `../../offline/diaries-cache.ts`. Tasks are judged by the domain (`diaries.ts`), the same rules `claim-title` checks.

## Rules and gotchas

- The tasks of a claimed tier always read as done, even when an edit or delete took the workout away: a claim is permanent.
- Progress text rounds down, so a task never reads as reached while it is still open.
- Claiming and wearing need a connection; offline the saved diaries show with their notice.
- A title key this app version does not know (`diaryTitle` returns null) is hidden, so a friend on a newer version never shows a raw key.
- The gym shelf on Train reads the same claims (`claimedTierCounts`).

## Testing

- Unit: `tests/domain/diaries.test.ts`, `tests/catalog/diaries.test.ts`, `tests/web/diary-rules.test.ts`.
- E2E (stack): `e2e/diaries.spec.ts`, `e2e/a11y.spec.ts`, `e2e/load-errors.spec.ts`.

## Manual Notes

Notes under this heading are written by humans and preserved on regeneration.
