# Halaqa

Local-first collaborative study notes. npm workspaces: `packages/core` (model, FSRS, tests), `apps/sync` (Cloudflare Worker), `apps/app` (Expo, Android + web). Read `DECISIONS.md` before changing sync, auth or the editor bridge.

## Checks (same as CI)

- `npm run typecheck`, `npm run lint` (zero warnings), `npm test` (the sync tests start `wrangler dev` themselves).
- `src/data/hooks.ts` is `'use no memo'` on purpose: the React Compiler caches reads of the mutable store.

## Releases

- No PRs: commit and push to `main`.
- Android: bump `expo.version` in `apps/app/app.json` and push. The **Android APK** workflow builds and attaches `Halaqa-<version>.apk` to release `v<version>` (re-runs replace the APK). Don't build APKs locally; the laptop is slow.
- Web: `npx expo export -p web` then `npx wrangler deploy` in `apps/app` (Workers static assets, SPA fallback, headers in `public/_headers`).
- Sync server: `npx wrangler deploy` in `apps/sync`.
- After a push, check both workflows: `gh run list -L 3`.
