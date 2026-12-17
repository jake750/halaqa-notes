<p align="center">
  <img src="apps/app/assets/logo.svg" width="88" alt="Halaqa logo: six classmates around one shared note" />
</p>

<h1 align="center">Halaqa · حلقة</h1>

<p align="center">
  <b>Study notes your whole group writes together, on any device, even offline.</b><br/>
  Live cursors, version history, and flashcards from your highlights scheduled with FSRS.
</p>

<p align="center">
  <a href="https://halaqa-notes.fourat750.workers.dev">Web app</a> ·
  <a href="../../releases/latest">Android APK</a> ·
  <a href="DECISIONS.md">Architecture & decisions</a>
</p>

<p align="center">
  <img src="docs/two-devices.gif" width="900" alt="Two devices editing the same note live" />
</p>

## What it does

- **Write together, live.** Everyone in a study group edits the same notes at the same time and sees each other's cursors and names.
- **Works offline.** Every edit is saved on the device first. Write on the bus with no signal; it merges with everyone else's edits when you reconnect. Nothing is ever lost or overwritten. This is a CRDT (Yjs), not "last write wins".
- **Rich notes.** Headings, lists, checklists, quotes, code blocks with highlighting, LaTeX math (KaTeX) and images.
- **Arabic and English in the same note.** Each paragraph takes its own direction, so mixed notes read right. The whole interface is available in English or Arabic (full RTL), in light or dark.
- **Version history.** Versions are saved automatically while you write. View any version and restore it; restoring is itself an edit, so it never destroys work.
- **Groups with invite links.** No accounts, no passwords. Pick a name, share a link, and your classmates are in.
- **Flashcards from highlights.** Select a sentence and tap *Make card*. Halaqa drafts a fill-in-the-blank card from it.
- **FSRS spaced repetition.** A daily review screen (keyboard shortcuts on web), a streak, retention, a 12-week heatmap and a 7-day forecast. Cards are shared with the group; each person keeps their own schedule.

| Home | Editor | Review |
|---|---|---|
| <img src="docs/home.png" width="260"/> | <img src="docs/editor.png" width="260"/> | <img src="docs/review.png" width="260"/> |
| **Arabic interface** | **Stats** | **Light theme** |
| <img src="docs/home-ar.png" width="260"/> | <img src="docs/stats.png" width="260"/> | <img src="docs/editor-light.png" width="260"/> |

## How it works

```mermaid
flowchart LR
  A["Android app<br/>(Expo + SQLite)"] <-- "Yjs updates over WebSocket" --> S["Cloudflare Worker<br/>+ one Durable Object per group"]
  W["Web app<br/>(Expo web + IndexedDB)"] <-- "Yjs updates over WebSocket" --> S
```

- **Local-first data:** one Yjs document per study group (notes, members, cards, versions) and one private document per device (your groups, review schedule, settings). Storage is IndexedDB on web and SQLite on Android.
- **Sync server:** a Cloudflare Worker that routes each group to its own Durable Object (y-partyserver), which relays updates live and keeps a copy in SQLite. It runs on the free tier and hibernates when idle.
- **Capability links:** the room id is a SHA-256 hash of the invite secret, and the server checks the hash before accepting a socket. Secrets are never stored on the server.
- **One editor everywhere:** Tiptap runs in an Expo DOM component, which is a WebView on Android and inline on web, and syncs with the native Yjs document over a small bridge.

The full reasoning, the trade-offs and the diagram are in **[DECISIONS.md](DECISIONS.md)**.

## Tests that prove the hard parts

```bash
npm test          # core (26 tests) + sync server (5 tests, real Durable Object in workerd)
npm run typecheck # TypeScript strict across all packages
npm run lint      # ESLint, zero warnings
```

- **Convergence:** two and three clients edit the same paragraph offline and exchange updates in random order. A 40-seed fuzz test checks they always end identical. Arabic plus English text is covered.
- **FSRS:** first intervals, the lapse and relearning flow, the desired-retention effect, the daily queue rules, and the stats.
- **Sync server:** live relay, an offline phone reconnecting and merging, a late joiner rebuilding an old version, and rejection without a valid key.

CI runs all of this on every push, and builds the Android APK on GitHub Actions.

## Run it locally

Requires Node 20 or newer.

```bash
npm install
npm run web                 # web app at http://localhost:8081
npm run sync:dev            # optional: local sync server on :8787
```

To try two devices on one computer, open a second tab at `http://localhost:8081/?profile=b`. Each profile has its own local database and identity. Create a group in one tab, copy its invite link, and open it in the other.

Android: install the APK from the [latest release](../../releases/latest), or build it yourself with `npx expo run:android` in `apps/app`.

Point the app at your own sync server with `EXPO_PUBLIC_SYNC_HOST=your-worker.workers.dev`, and deploy the server with `npx wrangler deploy` in `apps/sync`.

## Project layout

```
packages/core   Shared model: Yjs schema, versions, FSRS scheduling, stats, capability links (+ tests)
apps/sync       Cloudflare Worker + Durable Object sync server (+ integration tests)
apps/app        Expo app for Android and web: screens, editor, local store
```

## Stack

Expo SDK 58 · React Native 0.88 · React 19 + React Compiler · expo-router · Reanimated 4 · Yjs · Tiptap 3 · KaTeX · ts-fsrs (FSRS-7) · Cloudflare Workers + Durable Objects · y-partyserver · Vitest · GitHub Actions
