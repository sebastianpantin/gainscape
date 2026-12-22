# web

**Parent context:** `../AGENTS.md`
**Generated:** 2026-10-01 · **Updated:** 2026-10-13

## Purpose

The React 19 PWA and its Vite root. Source lives in `src/`, static assets in `public/`, and the build-time service worker tooling in `build/`; each has its own `AGENTS.md`. The build output goes to `web/dist/` (ignored, never edit).

## Map

- `vite.config.ts`: root, the `/sb` proxy to the local Supabase API (for both `server` and `preview`; the PWA e2e suite runs on preview), the service worker plugin, the `__CHANGELOG__` and `__APP_BUILD__` defines, and vendor chunk groups.
- `changelog.yaml`: release history shown in the app, newest first; each entry's `prs` lists covered PR numbers and is kept out of the bundle. The app version is the newest entry (`APP_VERSION`); there is no other version constant.
- `index.html`: `#root` ships the loading skeleton `App` renders first, so the page paints before the scripts run (`tests/web/first-paint.test.ts` keeps the two equal). `.env.development`. UI rules: `../docs/design-system.md`; `/design` is DEV-only (`e2e/pages/dev-only.spec.ts`).

## Rules and gotchas

- `build/font-preload-plugin.ts` preloads the two fonts of the first screen, because a late font swap wraps lines and moves buttons; the build fails if a font file is renamed.
- `src/zod-config.ts` joins the `vendor-zod` chunk so `jitless` is set as soon as zod loads, before any chunk can trip zod's `new Function` probe against the Pages CSP (`e2e/pages/csp.spec.ts`). Keep it in that chunk group.
- `resolve.alias` swaps `@supabase/realtime-js` and `@supabase/storage-js` for `src/lib/platform/left-out-supabase-clients.ts`: `supabase-js` always imports both, the app uses neither, and they were 84 kB of the first load. Drop the alias before using a channel or a bucket.
- `.env.development` holds the local CLI stack's publishable key, the same for every install. `VITE_SUPABASE_URL` stays unset locally, so the client uses the `/sb` proxy. Never commit a hosted URL or key; production values come from the build environment (`../docs/production-auth.md`).
- `GAINSCAPE_PLAIN_HTTP` skips `@vitejs/plugin-basic-ssl` (PWA e2e serves plain http).
- `sw.js` exists only after `vite build`; the dev server registers no worker.
- `vite.config.ts` reads `changelog.yaml` once at startup: restart `make dev` after editing it. `src/lib/platform/changelog-rules.ts` validates it on every build, and `make deploy` refuses until every user-facing merged PR is in some entry's `prs`.
- A new build-time constant is declared in both `src/vite-env.d.ts` and `vite.config.ts`.
- Node-loaded files (`vite.config.ts`, `build/*.ts`) use `.ts` extensions and `import.meta.dirname`.
- The `@domain` alias is defined once, in `tsconfig.base.json` `paths`; `vite.config.ts` and `vitest.config.ts` read it through `resolve.tsconfigPaths`, so `tsc`, Vite and Vitest cannot drift.
- Ports come from `GAINSCAPE_WEB_PORT` and `GAINSCAPE_PREVIEW_PORT` (`build/ports.ts`) so a second worktree stack can run side by side.
- Use `make dev`, `make build-local` (development-mode build for the PWA e2e suite) and `make preview`, never `npm run` variants.

## Testing

- `vite.config.ts` has no unit test; `make e2e` and `make e2e-pwa` exercise it. Production build output is tested in `e2e/pwa/` or `e2e/pages/` (stack).

## Manual Notes

Notes under this heading are written by humans and preserved on regeneration.
