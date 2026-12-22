# Summary Feature

**Parent context:** `../AGENTS.md`
**Generated:** 2026-10-01 · **Updated:** 2026-10-14

## Purpose

The post-workout reveal at `/reveal`: XP per skill, level-ups, gear and challenge bonuses, personal records and loot from the server's `SessionSummary`, plus the session-scoped memory that lets other screens re-find that summary.

## Map

- `RevealScreen.tsx`: the screen and its choreography. `LootPanel.tsx`: the chest and its loot run.
- `reveal-rules.ts`: pure timeline, skip rules and every text the reveal shows (bonuses, challenge outcome, notices). Record lines come from `../../lib/workout/record-text-rules.ts`, shared with the Stats PR timeline. Put new decisions here.
- Share card: `ShareCardPanel.tsx` (the preview and the button), `share-card-rules.ts` (what the picture says), `share-card-layout.ts` (where everything goes, as a pure list of rectangles, texts and sprites), `share-card-canvas.ts` (paints that list and makes the PNG).
- `../../offline/finish-outcome.ts`: the Finish outcome the screen shows, remembered in `sessionStorage`.
- The summary types live in `@domain/types.ts` and are produced by `complete-session`.

## Rules and gotchas

- The summary comes from router state or `recallFinishOutcome(userId)`. Loot comes from `finishLootQuery` over every Session the outcome covers, falling back to the summary's drops when one is gone or offline. Offline, names come from the saved standing, exercise list and items caches instead of waiting on requests.
- Recall returns nothing for another account, so a different sign-in in the same tab never sees it. `forgetFinishOutcomeCovering` clears when any Session of the outcome is listed; history delete and edit (`../history/SessionDetailScreen.tsx`) call it so a removed session is not revealed. A recalled `plannedChallenge` is re-validated with `parsedDraftChallenge`.
- Choreography: every delay comes from `revealTimeline(revealShape(summary))`, compressed so the loot beat never starts after 1.5 s whatever the skill count. A skill that went up fills its bar once per level (`barRolls`), at most `MAX_FULL_ROLLS` times with the level number jumping to match, so a level up may push the takeover to 2.1 s but never further. Rows and bars mount only once the skills and the standing are loaded, so each joins the reveal's clock (`useLateS`) instead of starting its own, which keeps the bar, the level number and the takeover in step. A level up adds the takeover: once the last bar has filled, a full-screen `aria-hidden` layer shows one card from `levelUpTakeover`: the skill and its level for a single level up, or a summary listing every level up (biggest first) when there are several, so the wait stays the same however many skills went up. The biggest tier sets its frame, sparks, length and chime. The 1.5 s cap applies again after it. The takeover only decorates; the `Level up!` panel stays the record, so a skip removes the layer and loses nothing. Skip with the `Skip` button (on its own opaque strip above the tab bar, so it covers no text), a pointer press, Escape, or Enter away from a link, button or field. A skip from the button moves focus to the `Workout complete!` heading.
- The view follows the reveal (`followStops`, `useRevealFollow`): level ups, records, then the chest, each only as far down as needed and never up. The first touch, wheel or key ends it for good, and so does any scroll it did not make (a screen reader sends no such event). It never starts on a page that is already scrolled (Back to the reveal) or under reduced motion.
- Nothing plays for a history-only save or without a summary: `reveal-still` on `main` turns animations off. It stays on once the choreography settles, so rows that load late appear without animating. Under `prefers-reduced-motion` it starts settled; `e2e/a11y.spec.ts` asserts that.
- The level-up cue (chime and vibration via `../../lib/platform/celebration-effects.ts`, as the training-device settings allow) primes audio on mount, waits for a suspended context to resume, fires once at the peak of the takeover card with its tier (`LEVEL_UP_CELEBRATIONS`), and never after a skip. A plain level up keeps `LEVEL_UP_CELEBRATION`, which `e2e/reveal.spec.ts` asserts by its vibration.
- Loot with drops is a separate tap on `Open loot` (`LootPanel.tsx`); a skip of the reveal never opens it. The tap marks the remembered outcome opened (`markFinishLootOpened`), only when the reveal shows that same outcome, so an older reveal reached with Back leaves it alone; until then Train shows a chest in the gym that links back here. Opening fills a `role="status"` region with every row at once, so it announces once, and moves focus to the `Loot` heading. `lootSequence` (`loot-rules.ts`) only stages when each row appears: commonest first and a pet last, longer pauses before rarer drops, the whole run capped. The fanfare, flash and (for legendary) shake fire as the rarest drop lands, not on the tap. A tap or Escape during the run shows everything and plays a pending fanfare at once; reduced motion skips the run. Each row scrolls itself into view as it lands, because the panel sits at the bottom of the reveal.
- Share card:
  - It carries only the date, duration, total XP, level ups, best record, rarest drop, character, pet and gym. Never add a name, handle, note, bodyweight or effort: the picture leaves the app.
  - The PNG is ready before the tap, because Safari allows `navigator.share` only inside the tap: never put an `await` before `sharePicture`. It is drawn once the reveal settles and again when the loot is shown; a refetch keeps the drawn picture, so coming back from the share sheet does not disable the button.
  - Loot stays off the picture until the chest has been opened, or the preview would spoil it. That includes a new pet beside the character: the server already holds it, and the newest pet is the companion.
  - The preview is the canvas itself: the Pages CSP (`img-src 'self' data:`) blocks a `blob:` image.
  - `share-card-canvas.ts` and the layout load through a dynamic import, after the reveal settles; keep them out of static imports.
  - Text sizes are multiples of 8 because Silkscreen draws on an eighth of an em; other sizes blur. Sprites scale by whole numbers, and the gym grows when there is less to list. Colours are token names read from the page's CSS. Judge changes in the `/design` gallery (`../design/share-card-samples.ts`).
  - A closed share sheet (`AbortError`) shows nothing; any other failure downloads the file.
- Notices: `challengeNotAppliedText` when the draft planned a challenge but the summary has none (history-only saves keep the scroll; otherwise `complete-session` could not claim a scroll or the challenge or scroll is retired). `unappliedChangesText` when `storedContentDiffers` is set: the server already had this session with other content and stored nothing.
- `challengeFailReason` says the target rose when the server's `targetLoadsKg` floor is above the planned load, which happens when the e1RM rose since the challenge started.
- A hold or carry record (a `cardio` summary on a lift with a measure) reads in metres or seconds in either unit setting.
- The gear bonus line is hidden when the bonus is 0 or the summary predates gear.
- The Quests panel (`questRevealLines`) shows `summary.quests`: completions with quest points and XP in skill order, step progress, newly available quests and level ups from quest XP. Quest XP is not in `xpBySkill`, so these level ups are listed in the panel, not in `Level up!`, and play no cue. Quest names come from the cache-first quest log, loaded only when the summary has quest news.
- Skills, XP and the quest log come from `standingQuery` and `questsQuery` with `refetchOnMount: 'always'`, and the screen uses them only once fetched after mount (`loadedAfterMount`). The cache may still hold the standing from before this workout, which would show the old level. The item catalog comes from `itemCatalogQuery` and may be a cached copy: it changes only on deploy, so loot names stay readable when a later fetch fails.
- The reveal marks the PWA install card due (`markInstallCardDue`).

## Testing

- Unit (`make test-web`): `tests/web/reveal-rules.test.ts`, `loot-sequence.test.ts`, `share-card-rules.test.ts`, `share-card-layout.test.ts` (nothing leaves the card, no texts overlap), `share-picture.test.ts`, `record-text-rules.test.ts`, `tests/web/finish-outcome.test.ts` (storage faked with `tests/web/memory-storage.ts`).
- E2E (stack): `reveal.spec.ts` (skip, cue, loot tap, reduced motion), `loot.spec.ts`, `share-card.spec.ts` (`navigator.share` stubbed; only a real iPhone proves the sheet opens), `challenges.spec.ts`, `a11y.spec.ts`, and the flows that finish a workout.

## Manual Notes

Notes under this heading are written by humans and preserved on regeneration.
