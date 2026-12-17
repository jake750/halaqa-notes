# Decisions

Why Halaqa is built the way it is. Each entry gives the choice, the reason, and the trade-off.

## Architecture

```mermaid
flowchart LR
  subgraph Phone["Android app (Expo, React Native)"]
    UI1["Screens<br/>(React Native)"]
    ED1["Editor WebView<br/>Tiptap + replica Y.Doc"]
    ST1["Store<br/>canonical Y.Docs"]
    DB1[("SQLite<br/>update log")]
    UI1 --- ST1
    ED1 <-- "base64 Yjs updates<br/>+ awareness" --> ST1
    ST1 --- DB1
  end

  subgraph Web["Web app (same code, Expo web)"]
    UI2["Screens<br/>(react-native-web)"]
    ED2["Editor inline<br/>Tiptap"]
    ST2["Store<br/>canonical Y.Docs"]
    DB2[("IndexedDB<br/>y-indexeddb")]
    UI2 --- ST2
    ED2 <--> ST2
    ST2 --- DB2
  end

  subgraph CF["Cloudflare (free tier)"]
    W["Worker<br/>auth: room id = hash(secret)"]
    DO1["Durable Object<br/>one per study group"]
    SQL[("DO SQLite<br/>512 KB chunks")]
    W --> DO1 --- SQL
  end

  ST1 <-- "y-websocket protocol<br/>wss + ?key=secret" --> W
  ST2 <-- "y-websocket protocol" --> W
```

- **One Y.Doc per study group.** It holds the group's name, members, notes (title as `Y.Text`, body as an `XmlFragment` per note), flashcards and saved versions. Opening a group opens one document and one socket.
- **One personal Y.Doc per device.** It holds your profile, the groups you joined (with their invite secrets), your FSRS review states, your review log and your settings. It never leaves the device. Review progress is personal, while cards are shared.
- **Local first.** Every edit is written to local storage first (IndexedDB on web, SQLite on Android) and then sent to the server when there is a connection. The app opens and works with no network. The sync server is only a relay and a backup, never the source of truth.

## Sync and merging

| Decision | Why | Trade-off |
|---|---|---|
| **Yjs CRDT** for all shared data | Concurrent offline edits merge on their own and the result is the same on every device, with no server-side conflict logic. Mature, small, and has bindings for the editor (y-prosemirror via Tiptap). | Documents keep history metadata, so they grow over time. Acceptable for study notes. |
| **`gc: false`** on group docs | Version history uses Yjs snapshots, which only work if deleted content is kept. | Larger docs. Could be compacted later by rebuilding a doc from its latest state. |
| **Versions as Yjs snapshots** saved inside the doc | Every member sees the same history, and it syncs and works offline like everything else. A version is about 100 bytes plus a label. Restoring writes the old content as a *new* edit (after saving a "Before restore" version), so restoring never destroys anything and merges with concurrent edits. | Old versions are rebuilt on demand, which costs a little CPU on very long histories. |
| **Automatic versions** every 10 minutes of editing and when you leave a note you edited | Students should never have to remember to save. Duplicate snapshots are skipped. | |
| **Cloudflare Workers + Durable Objects** (`y-partyserver`) for sync | Free tier, a global edge, WebSockets with hibernation (an idle room costs nothing), and one Durable Object per group gives a single, consistent place to merge. SQLite storage in the DO keeps the doc between sessions. | Tied to Cloudflare. The protocol is standard y-websocket, so moving to another host is a small change. |
| **Doc stored in 512 KB chunks** in DO SQLite, saved with a 1.5 s debounce (max 8 s) | DO SQLite rows have a size limit and big groups with images pass it. The debounce turns a burst of typing into one write. | |
| **Calm sync status** | A small pill says "Synced", "Connecting…" or "Offline", with a quiet count of changes waiting. Tapping it explains in one sentence that everything is saved on the device and offers a retry. There are no red banners. Being offline is a normal state, not an error. | |

## Auth: capability links instead of accounts

- **No sign-up.** The first screen asks only for a display name. Students join a group by opening an invite link.
- **An invite link carries a 24-character random secret** in the URL fragment (`/join#k=…&n=…`). Browsers never send the fragment to a server, and the app removes it from history after reading it.
- **The room id is derived from the secret**: `roomId = first 20 hex chars of SHA-256("halaqa/room/" + secret)`. The Worker checks `sha256(key) == roomId` before any socket is accepted, and the Durable Object checks again. Knowing a room id is not enough to join, and the server never stores secrets.
- **Trade-off:** anyone with the link can join, as with Google Docs "anyone with the link". There is no per-member revocation yet. The fix would be to rotate the secret (create a new room and copy the doc). The secret travels in the WebSocket query string over TLS. It can appear in Cloudflare's request logs, which only the owner can see. A first-message auth handshake would remove that, and it is listed as future work.
- **SHA-256 is pure TypeScript** (`packages/core/src/capability.ts`), because Hermes on Android has no `crypto.subtle`. It is tested against known vectors.

## Editor

| Decision | Why |
|---|---|
| **Tiptap (ProseMirror) inside an Expo DOM component** (`'use dom'`) | React Native has no rich-text editor that supports collaborative cursors, math, code blocks and checklists. A DOM component runs the same editor code in a WebView on Android and inline on web, so there is one editor to maintain. |
| **Native owns the canonical Y.Doc; the WebView holds a replica** | Storage and network stay in one place (the RN side), and the WebView can be killed and re-created without losing anything. On load the editor sends its state vector and gets back only the missing diff. Updates cross the bridge as base64 with an origin tag, so they never echo back. Cursors cross the bridge as Yjs awareness updates. |
| **Per-paragraph direction** (`textDirection: 'auto'` plus `unicode-bidi: plaintext`) | Students mix Arabic and English in the same note. Each paragraph takes its direction from its first strong letter, so an Arabic line is right-aligned and an English line is left-aligned in the same note, and inline runs (an English term inside Arabic) keep their order. |
| **KaTeX for math, fonts not bundled** | KaTeX renders LaTeX fast and offline. Its 20 font files would add about 1 MB and Metro cannot bundle the CSS `url()`s, so the CSS is vendored without `@font-face`. Math uses the system serif. That looks a little less like print but works offline everywhere. |
| **Images stored inline** (resized to 1200 px, JPEG 0.72, base64) | Images sync and work offline with no separate file server or storage bill. The trade-off is that docs grow; the resize keeps a photo of a whiteboard at about 150 KB. |
| **"Make card" from a highlight** | Select text and a pill appears above the toolbar. The card draft is a cloze card: the sentence with the selection blanked out is the question and the selection is the answer. Both are editable before saving. The source text is marked (the highlight mark) so you can see which parts of a note already have cards. |

## Spaced repetition

- **FSRS-7 via `ts-fsrs` 6**, built synchronously (`defineScheduler` + `FSRS7Model`). FSRS is the current best open scheduler (the one Anki adopted). It needs about 20–30 % fewer reviews than SM-2 for the same retention.
- Learning steps are 1 min and 10 min, relearning is 10 min, desired retention defaults to 90 % (adjustable from 80 to 97 %), and there are 20 new cards a day (adjustable). Interval fuzz is on.
- **The queue is frozen when a session starts** so cards don't reshuffle under your thumb. Cards you fail come back in the same session if they are due within 20 minutes.
- Review state lives in the personal doc, keyed by `groupId:cardId`, so two classmates studying the same deck each keep their own schedule.
- **Stats** cover the streak, reviews today, true retention (pass rate on mature reviews), a 12-week heatmap, a 7-day forecast and young versus mature cards. They are computed from the local log, so they work offline.

## App

| Decision | Why |
|---|---|
| **Expo SDK 58, expo-router, React Compiler, typed routes** | One codebase for Android and web, file-based routes, and the compiler removes most manual memoisation. |
| **`'use no memo'` in `src/data/hooks.ts`** | Those hooks read a mutable store (live Yjs docs and sessions) and re-render through `useSyncExternalStore`. The compiler cached the reads on the store's identity, which never changes, so the sync pill stayed on "Connecting…" and the review queue came up empty. Turning it off for that one file fixed both. |
| **Platform files** `persistence.web.ts` / `persistence.native.ts` | y-indexeddb on web and a small append-only SQLite update log on Android (compacted to one row after 64 updates). |
| **`lib0/webcrypto` shim + `expo-crypto` polyfill** | Yjs and lib0 need `crypto.getRandomValues`, which Hermes lacks. A Metro resolver override points lib0 at a shim. |
| **Design** | Warm paper and malachite green (`#F7F6F2`, `#1F6B55`, a saffron highlight `#F2C14E`), IBM Plex Sans + IBM Plex Sans Arabic (one family that covers both scripts), Reanimated springs for every open, close and press, a glass tab bar and editor toolbar, and a circular reveal when switching themes on web. |
| **Logo** | Six classmates seen from above (a head and shoulders each) sitting in a circle around one shared note: a *halaqa*. It avoids the category clichés (books, graduation caps, brains). An earlier dashed-ring version was dropped because it read as a loading spinner. |
| **Text aligns to the interface direction** | On web, React Native Web gives each text `dir="auto"`, so a Latin name in the Arabic interface was left-aligned. The `T` component now aligns to the interface language while each run keeps its own direction. |

## Testing

- **Convergence** (`packages/core/test/convergence.test.ts`): offline edits to the same paragraph from two and three clients, concurrent title edits, offline note and card creation, Arabic plus English, and a 40-seed fuzz test where three clients make random offline edits and exchange updates in random order. Every run must end with identical documents.
- **Versions**: snapshot, list, rebuild, and restore that merges with a concurrent edit.
- **FSRS**: first-review intervals, the lapse flow, retention settings, the queue (due before new, learning before review, the new-per-day cap) and stats.
- **Capability links**: SHA-256 vectors, room id derivation, constant-time verification, and invite parsing.
- **Sync server** (`apps/sync/test/sync.test.ts`, against a real `wrangler dev` or the deployed URL): live relay, an offline phone reconnecting and merging plus a newcomer getting the merged state, a late joiner rebuilding an old version, rejection without a key, and the health and 404 routes.
- **Manual, in the browser:** two separate profiles in two tabs (`?profile=b`) editing the same note live, then one goes offline, both edit, and it reconnects with both edits merged.

## Tooling and CI

- **Web hosting on Cloudflare Workers static assets** (`apps/app/wrangler.jsonc`), with an SPA fallback and security headers in `public/_headers`. Cloudflare now sends new Pages projects to Workers, and this keeps the web app and the sync server on one free account. Address: `halaqa-notes.fourat750.workers.dev`; invite links and the Android intent filter point there.

- npm workspaces: `packages/core` (pure TypeScript, no React), `apps/sync` (Worker) and `apps/app` (Expo).
- `@cloudflare/workers-types` is pinned to v4 because y-partyserver's peer range doesn't accept v5 yet.
- `electron-to-chromium` is pinned to 1.5.509 because a fresh publish was missing from the registry mirror.
- GitHub Actions: **Check** (typecheck, ESLint with zero warnings, core tests, sync tests against `wrangler dev`) and **Android APK** (`expo prebuild` + Gradle `assembleRelease`, attached to the `v<version>` release). The APK is signed with a release key when the repo has the `ANDROID_KEYSTORE_*` secrets; otherwise it uses the debug key so a build always comes out.

## Future work

- Per-member removal: rotate the group secret.
- Auth handshake as the first socket message instead of a query parameter.
- Image uploads to R2 instead of inline base64 for very image-heavy groups.
- Background sync on Android (it syncs while the app is open today).
- Import and export: Anki `.apkg` and Markdown.
