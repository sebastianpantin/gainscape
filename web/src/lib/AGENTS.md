# lib

**Parent context:** `../AGENTS.md`
**Generated:** 2026-10-01 · **Updated:** 2026-10-20

## Purpose

`web/src/lib/` is the web app's non-visual layer: the Supabase client, auth, typed fetchers and RPC wrappers, the TanStack Query setup, per-user device stores and their pure rules. Decisions live in pure modules `tests/web/` covers without a stack; I/O modules only fetch and hand rows to them.

## Map

Files are grouped by area. A `-rules.ts` file sits in the same folder as its I/O sibling, and a new file goes in the folder of the area it serves.

- `platform/`: the Supabase client, Edge Function calls, auth, `keyedStore`, rate limits, cross-tab channels, online and route-focus hooks, device and celebration effects, and the changelog rules with the last seen release.
- `query/`: the TanStack Query client, every query definition, freshness and state rules, and `writes.ts`.
- `exercises/`: the exercise catalog and its device cache, custom exercises, exercise notes, search, swap substitutes and repeat keys.
- `workout/`: live-workout rules and stores: set editing, cardio, effort labels, supersets, warm-ups, plates, rest timer, training device, session timing and baseline, progression hints, the active workout bar, record text.
- `programs/`: program persistence, the Enrollment (`enrollment.ts`), `program-*-rules.ts`.
- `history/`: past sessions, the history overview and the last session of an exercise.
- `progress/`: standing, the skill map, recovery, weekly goal, weekly muscle volume, bodyweight trend and exercise progress.
- `collection/`: items, gear, challenges, the companion pet and the records collection.
- `profile/`: profile and its view, account actions, preferences and onboarding.
- `social/`: friends, feed and hiscores.
- `stats/`: the Stats screen's aggregate RPC reads (cache-first via `../offline/stats-cache.ts`) and their rules, one pair per section of `../features/stats/AGENTS.md`.
- `quests/`: the quest log (cache-first), `start-quest` and `quest-rules.ts` (board, step and requirement text, start errors).
- `garmin/`: Import from a Garmin file: the FIT reader, the Import review rules and the `import-activities` call.
- `ui/`: pure helpers behind shared components (number field, count-up, charts, toast, term help, week and month keys) and `glossary.ts`.
- The root keeps only small cross-cutting helpers: `format.ts`, `units.ts`, `names.ts`, `error-text.ts`, `json-rules.ts`, `rows.ts`, `reorder.ts`, `parsed.ts`.
- Start here: `platform/supabase.ts` (the one client), `platform/use-auth-session.ts` (auth boot), `platform/function-client.ts` (`invokeAsOwner`) and `query/` (the server data cache).
- `*-rules.ts` files and a few small modules (`units.ts`, `format.ts`, `error-text.ts`, `names.ts`, the caches) are pure; `tests/web/` covers them.
- A `<feature>.ts` beside a `<feature>-rules.ts` is the I/O half.
- `*-store.ts`: per-user settings kept only in this device's `localStorage`, never synced.
- `programs/program-*-rules.ts` cover following a program; the program engine itself is `@domain/program-*.ts`, imported only through `@domain/index.ts`.
- Only the contexts and `use*` hooks use React; everything else stays framework-free.
- `ui/glossary.ts` is the only home of jargon help text (`TermHelp`, the Settings effort hints, the first-run cards).
- `platform/device-effects.ts` and `platform/celebration-effects.ts`: audio, vibration and reduced motion. They are I/O only. `e2e/reveal.spec.ts` covers only the level-up cue; the loot and craft fanfares have no automated coverage.

## Rules and gotchas

### Boundaries

- Keep the pure/I/O split. Pure modules take their dependencies as arguments (`querySessionPage(client, ...)`, `queryRecentSets(client, since)`, `bootAuth(ports)`, `readCachedExercises(storage, ...)`), so integration tests can pass their own client and tests can fake time.
- Never import `platform/supabase.ts` from a pure module. It reads `window.location` and `import.meta.env` at import time, which breaks plain Vitest runs. Import `SupabaseClient` as a type only.
- `platform/changelog-rules.ts` must not import any app code, because plain Node loads it for `make changelog-unreleased` and `make deploy`. That is why `whatsNewMayOpen` takes `introPending` as a boolean.
- `profile/profile.ts` re-exports `profile/profile-rules.ts`; keep that re-export. No other module re-exports, so import from the module that defines the name (`countCollection` from `collection/collection-rules.ts`, not from `collection/collection-data.ts`).
- Use the domain engine through `@domain/*`. Never reimplement levels, strength, collection or the caps:
  - `HIGHEST_REPS` is the domain `MAX_SET_REPS`.
  - The set cap is `MAX_SETS_PER_SESSION`.
  - `finishedAtFor` caps a workout at `MAX_SESSION_DURATION_MS`, so a workout left open overnight still syncs.
- `progress/recovery-rules.ts` (recent days, on the client) is separate from the server's within-session `domain/fatigue.ts`. They share only `effortProximity`.
- `queryRecentSets` has no user filter; it relies on the owner-only `sets` RLS policy. Add an owner filter if `sets` ever becomes readable by friends.
- `feedPreviewQuery` deliberately uses `FRESH_FOR_MS` although the feed root is always stale.

### Server calls and errors

- Call Edge Functions with `invokeAsOwner`, not `supabase.functions.invoke`. It binds the token to one user id, refreshes once on a 401, and returns an outcome instead of throwing. It returns `needs_sign_in` only when the auth server rejects the session (a 4xx other than 429). A 429, a 5xx or a network failure is `retryable`.
- `platform/supabase.ts` wraps `fetch` so auth calls time out after `REQUEST_TIMEOUT_MS`. Refresh-token grants are excluded from the timeout.
- 429 handling is shared in `platform/rate-limit.ts`. A database `PT429` from a client write goes through `withFriendlyRateLimit` or `rateLimitedMessage`.
- A form field has one `parsed*` function returning `Parsed<T>` (`parsed.ts`); the error shown and the save both read it, so they cannot disagree. Never pair a `*Problem` check with a separate parse.
- Users never see a raw error code or database text. Every failure maps to a sentence, with a generic fallback (`programErrorText`, `pinProblemText`, the account export and delete messages).
- `emailChangeProblem` does not use `authErrorMessage` on purpose: `authErrorMessage` would call a 403 an invalid link.
- A password change re-checks the current password against the email `getUser()` returns now, not a cached one. Only `invalid_credentials` means the password was wrong.
- Row shapes are hand-written zod `*RowSchema`s (`*Row` is `z.infer`); the select is `columnsOf(schema, embedded)` (`rows.ts`), so they cannot drift; only selects with a join hint (`!inner`, `!fkey`) stay hand-written. Every read goes through `parsedRows`/`parsedRow`, never a cast; a malformed answer fails with `UNREADABLE_ROWS_TEXT`. Enums are strict, so an older cached PWA rejects a new server value and falls back to its saved copy: ship the client value a release before the server writes it. String numerics: `numericColumn`, then `Number(...)`.

### Must stay in sync with SQL

- `MINIMUM_PASSWORD_LENGTH` (12) is also set in `supabase/config.toml`. Import it from `platform/auth-links.ts`.
- `parsedName` rejects blank names, control characters and bidi controls (U+202A to U+202E, U+2066 to U+2069), counting code points like `char_length`. Migration 036's display name check restates it.
- `trimNote` trims JS whitespace plus U+0085. That is the same set `save_exercise_note` trims since migration 038.
- The row types in `programs/program-facts-rules.ts` match migration 023.
- `followStatus` mirrors `private.compiled_program_definition`:
  - A planned progression counts as `none` when the exercise's load type is not `external`.
  - While the load type is still unknown (the status is `undecided` until exercises load), the planned progression is kept.
  - This stops a load type change from leaving the status stuck.
- `collection/challenge-rules.ts` volume rounds each weight to 2 decimals, as the server stores it, and bodyweight counts nothing. It shows the target as met only within the judge's `FLOAT_TOLERANCE`. `challengeLoadKg` rounds up, the way `roundPrescribedLoad` rounds program loads down.
- Exercise progress and bodyweight trend:
  - `progress/exercise-progress-rules.ts` uses RIR for e1RM only when `rir_source` is `logged`.
  - `progress/plateau-rules.ts` never flags a lift whose latest session a program drove (`prescription_ref`), so it cannot second-guess the program's deloads.
  - `queryProgressSets` reads the `exercise_progress_sets` RPC (058, with each session's `local_date` since 064): one `jsonb` value, which PostgREST's 1000-row `max_rows` does not cap.
  - `progress/bodyweight-trend.ts` reads newest first, so a row cap drops the oldest days.
- `BODYWEIGHT_LOAD_NOT_ZERO_CODE` and `UNKNOWN_EXERCISE_CODE` (in `workout/exercise-edit-rules.ts`) are mapped by both the finish flow and the history save.

### Query cache

- `createQueryClient` has no retries and uses `networkMode: 'always'`. A failed or offline load then shows its problem at once, not a skeleton; supabase-js retries GETs except History's list and the profile (`.retry(false)`); `tests/web/query-client.test.ts` pins it.
- `FRESH_FOR_MS` (60 s) only limits how long changes from other devices take to show; the reads only Train home adds (`HOME_QUERY_ROOTS`) wait 5 min, as this device's writes refresh them. Every Write to queried data calls `wrote(queryClient, write)` (`query/writes.ts`) once, after the server accepted it. Features never invalidate or set queries to stay fresh; only optimistic patches (`useProfile().replace`, the feed's gz) and the Items catalog reload set data.
- `wrote` broadcasts on `gainscape.data-changes`, shows in this tab what the Write brought (saved profile, crafted inventory, refetched pins and weekly goal) and invalidates the rest of the change's roots. It skips only a query it just put fresh data in, so a refetch started before a second optimistic save cannot undo it. If showing fails, it invalidates and rethrows.
- `tests/web/writes.test.ts` checks every Write leaves nothing stale in the writing tab that other tabs refresh.
- Roots are typed `QueryRoot`, derived from the keys in `EVERY_QUERY`, so a root cannot drift from a key. Every factory is in `EVERY_QUERY`, and its root is changed by a Write, always stale or a catalog; tests fail otherwise.
- `account-reset` resets every query but the catalogs instead of invalidating it, so no screen shows pre-reset data while it refetches.
- A saved copy (`fromCache: true`) and anything read offline get a `staleTime` of 0, so they retry on the next visit and on reconnect.
- Always stale:
  - friends, feed, hiscores and friend profile, because other people change them;
  - program templates and enroll choices, because their cache-first loaders drop `fromCache`;
  - the first-run training history check, so the intro never comes back after a first workout.
- `programs-changed` shows the saved program list and still refetches it; a deleted workout leaves History at once and History still refetches, as later Sessions are recomputed. Program publishing and removing a friend drop their queries in this tab, so no stale list flashes.
- Enrollment writes need no `wrote`: `programs/enrollment.ts` tells its own hooks. Nor do Gz and friend requests other than removal: those reads are always stale.
- A finished workout refreshes every tab, this one too, through `useBroadcastWrites`, which listens for `synced` and `deleted` on the `gainscape.drafts` channel. The finish flow calls no `wrote`.
- Query keys carry the user id, and `App.tsx` clears the client when the user changes.
- Some keys sit under another key on purpose, so invalidating or removing the parent covers them too:
  - `feedPreviewQuery` under `FEED_QUERY_PREFIX`
  - `recentSetsQuery` under `['history', userId]`
  - `ownedPetsQuery` under `['items', userId, 'pets']`
- `loadedState` keeps showing data after a failed background refresh. TanStack Query v5 sets status `error` but keeps the data.

### Device storage and offline

- Per-user keys follow `gainscape.<name>[.vN].<userId>` (`gainscape.last-summary` and `gainscape.chunk-reload-at` are not per user). To change a stored shape, bump the version and remove the retired keys. Parse stored JSON defensively (zod, or a guard via `parsedJson`), because it can be stale, corrupt or another user's.
- Per-user `Storage` records go through `keyedStore(prefix, parse, format?)` in `platform/keyed-store.ts`: `read` never throws and falls back to `parse(null, userId)`, `save` and `forget` swallow storage errors. Never hand-roll a store. Get storage from `deviceStorage()`/`tabStorage()` there (null when blocked).
- Every new per-user `gainscape.` key needs two changes:
  - `tests/web/user-device-data.test.ts` must write it. The test scans `web/src` for key names and fails on a key it does not write.
  - `forgetUserDeviceData` in `../offline/user-device-data.ts` must forget it.
- The companion pet survives `forgetUserProgressData` but not `forgetUserDeviceData`.
- Stores never throw:
  - Blocked storage reads as the defaults, and `deviceStorage()` returns null.
  - `readOnboarding` and `readLastSeenRelease` write the value back to tell `absent` from `unavailable`.
  - A blocked notify prompt counts as answered, so the prompt never nags.
- `ui/use-count-up.ts` counts up from the value this device last showed (`ui/last-seen-number-store.ts`, per user and metric; the Train hero and Skills cards share skill XP). A first view, a drop and reduced motion jump straight to the value. The value is saved only when the count ends, so a screen left mid-count counts again.
- Only `exerciseListLoadQuery` reads and writes the exercise cache (`loadExercisesCacheFirst`); imperative code uses `fetchQuery` or `fetchLatestExerciseList`. The cache holds every exercise, archived ones included. Every reader that wants the training list applies `activeExercises`. A cached activity without `tracksDistance` reads as true.
- Offline, fetchers fail at once (`failFastWhenOffline`, `OfflineError`), and cache-first loaders show the saved copy without sending a request. `useOnlineSignal` (`platform/use-online.ts`) gives loaders a reconnect counter to reload on.

### Browser behaviour

- `useRouteFocusAndTitle` moves focus only on a pathname change: it waits up to 3 s for a `main` without `aria-busy`, polls until the `h1` really has focus, leaves focus alone while a `dialog[open]` shows or focus is inside `main`, and saves scroll per location key so Back returns there. The tab bar and the active workout bar link with `RESUME_SCREEN` state, so they return to where that screen was left (you keep your place in a workout); every other link starts at the top. The restore retries until the screen is tall enough, and stops at the first touch, wheel or key.
- `playTones` plays only if a suspended `AudioContext` resumes within 500 ms, so a frozen page never beeps late. Every device call is guarded with try/catch.
- `restAlertIsFresh` gives a 5 s grace, so a page that thaws late stays quiet. `claimRestAlert` lets only one tab alert per rest.
- `platesPerSide` loads the heaviest plates first, like a gym, then falls back to the fewest plates; not greedy.
- React keys for repeated exercises come from `exerciseKeys`; workout cards key by the draft's `clientId`.
- The enroll form is generated from the template definition, with no code per program. Custom templates bind `x_<exercise hex>` lifts, and a `<lift>Lift` option picks a lift's key. Archived and custom exercises never bind.

## Testing

- Run `make test-web` (no stack), or one file with `npx vitest run tests/web/<name>.test.ts`. A new rules module gets `tests/web/<module>.test.ts`. Real queries and RPCs are tested in `tests/integration/`, screen behaviour in `e2e/`.
- Tests whose file name does not match the module are listed in `tests/web/AGENTS.md`.
- These have no direct unit test: `profile/account.ts` (except `changePassword`), `exercises/custom-exercises.ts`, `platform/function-client.ts`, `collection/items.ts`, `progress/skill-map.ts`, `progress/standing.ts`, `platform/use-auth-session.ts`, and `platform/device-effects.ts` and `platform/celebration-effects.ts` (covered by e2e only). Changing logic in one: move the decision into a tested pure function.

## Manual Notes

Notes under this heading are written by humans and preserved on regeneration.
