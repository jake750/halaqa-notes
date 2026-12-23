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

  ST1 <-- "y-websocket protocol<br/>key in the first message" --> W
  ST2 <-- "y-websocket protocol" --> W
```

- **One Y.Doc per study group.** It holds the group's name, members, notes (title as `Y.Text`, body as an `XmlFragment` per note), flashcards and saved versions. Opening a group opens one document and one socket.
- **One personal Y.Doc per device.** It holds your profile, the groups you joined (with their invite secrets), your FSRS review states, your review log and your settings. Review progress is personal, while cards are shared. It is backed up to its own server room, whose id is derived from a random `syncSecret` like a group's. The **recovery link** (`/restore#p=…`) carries that secret: opening it on a new device downloads the backup, merges it and re-opens every group. Without the link nobody can find or open the room. (An earlier README said the identity was "per person"; it is per device, and the recovery link is how a person moves it.)
- **Local first.** Every edit is written to local storage first (IndexedDB on web, SQLite on Android) and then sent to the server when there is a connection. The app opens and works with no network. The sync server is only a relay and a backup, never the source of truth.

## Sync and merging

| Decision | Why | Trade-off |
|---|---|---|
| **Yjs CRDT** for all shared data | Concurrent offline edits merge on their own and the result is the same on every device, with no server-side conflict logic. Mature, small, and has bindings for the editor (y-prosemirror via Tiptap). | Documents keep history metadata, so they grow over time. Acceptable for study notes. |
| **`gc: false`** on group docs | Version history uses Yjs snapshots, which only work if deleted content is kept. | Larger docs. Could be compacted later by rebuilding a doc from its latest state. |
| **Versions as Yjs snapshots** saved inside the doc | Every member sees the same history, and it syncs and works offline like everything else. A version is about 100 bytes plus a label and a hash of the note's text, so autosave skips identical versions without rebuilding anything. | Old versions are rebuilt on demand, which costs a little CPU on very long histories. |
| **Restore as a block diff** | The first version deleted the whole note and re-inserted the old one, so a classmate typing at the same moment lost their paragraph. Restore now matches top-level blocks by content (LCS), keeps the ones that are unchanged, and only deletes or inserts the ones that differ. Titles use a text diff. A test restores while another client types elsewhere and checks both survive. | Words typed inside a block that did not exist in the restored version go with it; the automatic *Before restore* version keeps them. |
| **"Offline edits" checkpoint** | When a device reconnects after typing offline, it saves a version of each note it edited before merging. If the merge surprises someone, the offline text is one tap away. | One extra version per offline session. |
| **Automatic versions** every 10 minutes of editing and when you leave a note you edited | Students should never have to remember to save. Duplicate snapshots are skipped. | |
| **Cloudflare Workers + Durable Objects** (`y-partyserver`) for sync | Free tier, a global edge, WebSockets with hibernation (an idle room costs nothing), and one Durable Object per group gives a single, consistent place to merge. SQLite storage in the DO keeps the doc between sessions. | Tied to Cloudflare. The protocol is standard y-websocket, so moving to another host is a small change. |
| **Incremental saves** in DO SQLite | Each debounced save (1.5 s, max 8 s) appends only the updates received since the last one. Every 200 rows, or when a catch-up is bigger than one chunk, the doc is rewritten as one state in 512 KB chunks. A failed save keeps its updates and is tried again, and the room saves at once when the last device leaves. The first version rewrote the whole document on every save, which grew with the group. | |
| **Server limits** | Browser origins are allowlisted (native apps send none), sockets are rate-limited per IP with the Workers rate-limit binding (600 a minute: a device opens one socket per group, and a classroom can share one address), and each room caps the doc at 24 MB (then read-only), devices at 64 and messages at 400 per 10 s. A socket may send 256 KB before it authenticates and is closed after 10 s if it doesn't. | A device's catch-up is one frame, so the frame cap equals the doc cap. The first version capped frames at 2 MB: a long offline session with photos was refused, sent again on every reconnect, and never synced. Cloudflare accepts up to 32 MiB per received message. |
| **Hourly server backups** | The DO stores a Yjs snapshot (V2) at most once per hour of activity and keeps the last 72. Each one is the group as it was *before* the change that made it due, so wiping a quiet group never becomes its newest backup. Members can list them and restore one from the app: missing notes and cards come back, changed notes get a *Before restore* version and a block-diff restore, and notes added since are kept. | Three days of hourly points, not a full history. |
| **The editor sends in small batches** (`src/editor/outbox.ts`) | The first letter leaves at once, the rest of a burst together, at most every 120 ms. Each keystroke used to make two messages, so holding Backspace for a few seconds passed the server's 400 messages per 10 s: it closed the connection, and the reconnect saved needless *Offline edits* versions. What is waiting goes out when the note is left or the page hidden. | A classmate sees fast typing in steps of about an eighth of a second. |
| **Calm sync status** | A small pill says "Synced", "Connecting…" or "Offline". Tapping it explains in one sentence that everything is saved on the device and offers a retry. There are no red banners. Being offline is a normal state, not an error. | |
| **"Unsynced" from the server's own state vector** | The old count of local updates was a guess. Now each local edit marks the group unsynced, and after a short pause the app asks the server for its state vector (`sv` custom message). Only when that vector covers the local one does the pill go back to Synced. | One small round trip per burst of typing. |

## Auth: capability links instead of accounts

- **No sign-up.** The first screen asks only for a display name. Students join a group by opening an invite link.
- **An invite link carries a 24-character random secret** in the URL fragment (`/join#k=…&n=…`). Browsers never send the fragment to a server, and the app removes it from history after reading it.
- **The room id is derived from the secret**: `roomId = first 20 hex chars of SHA-256("halaqa/room/" + secret)`. The Worker checks `sha256(key) == roomId` before any socket is accepted, and the Durable Object checks again. Knowing a room id is not enough to join, and a group's room never stores its secret. The exception is the private backup of a person's own profile: it lists their groups with their invite secrets, because that is what the recovery link has to bring back. It sits in a room of its own, under a key only that link carries, but it is not encrypted.
- **The key is the first message, not part of the URL.** The socket URL carries only the room id. The client sends `auth:<key>` as its first message; the server checks the hash, and until then sends nothing and holds the socket's messages (replayed in order once it passes). A wrong key closes with code 4401. The first version put the key in the query string, where it could reach request logs.
- **Trade-off:** anyone with the link can join, as with Google Docs "anyone with the link". There is no per-member revocation yet. The fix would be to rotate the secret (create a new room and copy the doc).
- **Android App Links:** the intent filter has `autoVerify` for `/join` and `/restore`, and the web app serves `/.well-known/assetlinks.json`. expo-router hands a URL fragment to the screen as `params['#']`, which the join screen reads (it only read `window.location` before, so links opened in the app found no key).
- **SHA-256 is pure TypeScript** (`packages/core/src/capability.ts`), because Hermes on Android has no `crypto.subtle`. It is tested against known vectors.

## Editor

| Decision | Why |
|---|---|
| **Tiptap (ProseMirror) inside an Expo DOM component** (`'use dom'`) | React Native has no rich-text editor that supports collaborative cursors, math, code blocks and checklists. A DOM component runs the same editor code in a WebView on Android and inline on web, so there is one editor to maintain. |
| **Native owns the canonical Y.Doc; the WebView holds a replica** | Storage and network stay in one place (the RN side), and the WebView can be killed and re-created without losing anything. On load the editor sends its state vector and gets back only the missing diff. Updates cross the bridge as base64 with an origin tag, so they never echo back. Cursors cross the bridge as Yjs awareness updates. |
| **Only the open note crosses the bridge** | The first version forwarded every group update, so a classmate typing in another note woke the WebView. Now a transaction is forwarded only if it touches the open note (its body, title or entry), as a diff against the clocks the editor already has, so skipped updates are never a gap. |
| **Remote carets and selections** | Colours from other devices are validated (6-digit hex) and names clamped to 40 characters before they reach the DOM. Selections are drawn with the person's colour at low opacity, and carets re-colour when someone changes their colour. |
| **Toolbar overflow hint** | On a phone the toolbar scrolls sideways; a fade and a "more" button show there is more, and hide at the end. |
| **Per-paragraph direction** (`textDirection: 'auto'` plus `unicode-bidi: plaintext`) | Students mix Arabic and English in the same note. Each paragraph takes its direction from its first strong letter, so an Arabic line is right-aligned and an English line is left-aligned in the same note, and inline runs (an English term inside Arabic) keep their order. |
| **KaTeX for math, fonts not bundled** | KaTeX renders LaTeX fast and offline. Its 20 font files would add about 1 MB and Metro cannot bundle the CSS `url()`s, so the CSS is vendored without `@font-face`. Math uses the system serif. That looks a little less like print but works offline everywhere. |
| **Images stored inline** (resized to 1200 px, JPEG 0.72 or WebP for formats that can be see-through, base64) | Images sync and work offline with no separate file server or storage bill. The trade-off is that docs grow; the resize keeps a photo of a whiteboard at about 150 KB. The picker, a pasted screenshot and a dropped file end the same way. Only `data:` images are shown: a web address inside a note would tell a stranger's server who reads it, and when. |
| **Formulas open in a small dialog** with a live preview | The browser's `prompt()` showed one line of raw LaTeX and is missing in the Android WebView. The dialog edits existing formulas too, and says when one isn't finished. |
| **Direction of lists, quotes and empty lines as decorations** | `dir="auto"` doesn't look inside children that have a `dir`, so Arabic lists had their bullets on the left. The direction is worked out when drawing. Nothing about it is written to the shared document, because older apps delete nodes and marks their schema doesn't know. |
| **"Make card" from a highlight** | Select text and a pill appears above the toolbar. The card draft is a cloze card: the sentence with the selection blanked out is the question and the selection is the answer. Both are editable before saving. The source text is marked (the highlight mark) so you can see which parts of a note already have cards. |

## Spaced repetition

- **FSRS-7 via `ts-fsrs` 6**, built synchronously (`defineScheduler` + `FSRS7Model`). FSRS is the current best open scheduler (the one Anki adopted). It needs about 20–30 % fewer reviews than SM-2 for the same retention.
- Learning steps are 1 min and 10 min, relearning is 10 min, desired retention defaults to 90 % (adjustable from 70 to 97 %), and there are 20 new cards a day (adjustable). Interval fuzz is on.
- **The queue is frozen when a session starts** so cards don't reshuffle under your thumb. Cards you fail come back in the same session if they are due within 20 minutes.
- Review state lives in the personal doc, keyed by `groupId:cardId`, so two classmates studying the same deck each keep their own schedule.
- **Stats** cover the streak, reviews today, true retention (pass rate on mature reviews), a 12-week heatmap, a 7-day forecast and young versus mature cards. They are computed from the local log, so they work offline.

## App

| Decision | Why |
|---|---|
| **Expo SDK 58, expo-router, React Compiler, typed routes** | One codebase for Android and web, file-based routes, and the compiler removes most manual memoisation. |
| **A cached index per group, with channels** (`src/data/group-index.ts`) | The first version re-rendered every screen on every keystroke and every cursor move, and turned the React Compiler off in the hooks file to make it work. Now each group has an index that maps a transaction's changed types to channels (meta, members, notes, cards, versions, previews) and recomputes only those. Hooks subscribe to one channel and get the same object back until it changes, so the compiler stays on. Presence (cursors, who is here) is its own channel and only notifies when the visible list changes. Note previews are cached per note. |
| **Platform files** `persistence.web.ts` / `persistence.native.ts` | y-indexeddb on web and a small append-only SQLite update log on Android, compacted to one row while the app runs once it passes 64 rows. Clearing a group (leaving it) waits for the last write before deleting, so a late write cannot bring the rows back. |
| **Empty notes are dropped, deleted notes go to a trash** | A note you created and left without a title or text is removed when you leave it, unless someone else is in it. Moving a note to the trash shows an Undo toast; the trash lists deleted notes to restore or delete for good. |
| **Errors have a screen** | If local storage fails to open, the app shows a short message and a retry instead of a blank screen, and an `ErrorBoundary` catches a crashing screen. |
| **`lib0/webcrypto` shim + `expo-crypto` polyfill** | Yjs and lib0 need `crypto.getRandomValues`, which Hermes lacks. A Metro resolver override points lib0 at a shim. |
| **Design** | Warm paper and malachite green (`#F7F6F2`, `#1F6B55`, a saffron highlight `#F2C14E`), IBM Plex Sans + IBM Plex Sans Arabic (one family that covers both scripts; on the web as small WOFF2 pieces the browser fetches when a script is on the page, made by `scripts/build_web_fonts.py`), plain SVG icons on the web instead of `react-native-svg`, Reanimated springs for every open, close and press, a glass tab bar and editor toolbar, and a circular reveal when switching themes on web. |
| **Logo** | Six classmates seen from above (a head and shoulders each) sitting in a circle around one shared note: a *halaqa*. It avoids the category clichés (books, graduation caps, brains). An earlier dashed-ring version was dropped because it read as a loading spinner. |
| **Text aligns to the interface direction** | On web, React Native Web gives each text `dir="auto"`, so a Latin name in the Arabic interface was left-aligned. The `T` component now aligns to the interface language while each run keeps its own direction. |

## Testing

- **Convergence** (`packages/core/test/convergence.test.ts`): offline edits to the same paragraph from two and three clients, concurrent title edits, offline note and card creation, Arabic plus English, and a 40-seed fuzz test where three clients make random offline edits and exchange updates in random order. Every run must end with identical documents.
- **Versions**: snapshot, list, rebuild, and restore that merges with a concurrent edit.
- **FSRS**: first-review intervals, the lapse flow, retention settings, the queue (due before new, learning before review, the new-per-day cap) and stats.
- **Capability links**: SHA-256 vectors, room id derivation, constant-time verification, and invite parsing.
- **Sync server** (`apps/sync/test/sync.test.ts`, against a real `wrangler dev` or the deployed URL): live relay, an offline phone reconnecting and merging plus a newcomer getting the merged state, a late joiner rebuilding an old version, rejection without a key, and the health and 404 routes.
- **App layer** (`apps/app/test`, Vitest in Node with `react-native` stubbed): the group index wakes only changed channels and returns the same objects otherwise; the bridge filter forwards only the open note and a replica fed diffs ends identical; the store marks local and editor edits unsynced until the server's state vector covers them, sends the key as the first message (never in the URL) and saves one *Offline edits* version on reconnect; presence is cleaned; invite and recovery links parse from the web URL and from `params['#']`; cloze drafts blank the selected occurrence.
- **Editor pieces** (same folder): the caret in the title while a classmate types in it, the direction of blocks, which pictures a paste takes, and the batching of what the editor sends, including a key held down.
- **End to end** (`scripts/e2e_two_tabs.py`, Playwright in CI): two browser profiles, an invite opened before onboarding, typing both ways, the remote caret with its name, the remote selection's colour, the server acknowledging every edit, and no console errors.
- **Manual, in the browser:** two separate profiles in two tabs (`?profile=b`) editing the same note live, then one goes offline, both edit, and it reconnects with both edits merged.

## Tooling and CI

- **Web hosting on Cloudflare Workers static assets** (`apps/app/wrangler.jsonc`), with an SPA fallback and security headers in `public/_headers`. Cloudflare now sends new Pages projects to Workers, and this keeps the web app and the sync server on one free account. Address: `halaqa-notes.fourat750.workers.dev`; invite links and the Android intent filter point there.

- npm workspaces: `packages/core` (pure TypeScript, no React), `apps/sync` (Worker) and `apps/app` (Expo).
- `@cloudflare/workers-types` is pinned to v4 because y-partyserver's peer range doesn't accept v5 yet.
- `electron-to-chromium` is pinned to 1.5.509 because a fresh publish was missing from the registry mirror.
- GitHub Actions: **Check** (typecheck, ESLint with zero warnings, core, app and sync tests; then a second job exports the web app, writes the gzip size of each chunk to the summary and runs the two-browser E2E against a local sync server) and **Android APK** (`expo prebuild` + Gradle `assembleRelease`, attached to the `v<version>` release). The APK is signed with a release key when the repo has the `ANDROID_KEYSTORE_*` secrets; otherwise it uses the debug key so a build always comes out. The workflow prints the signing certificate's SHA-256 for `assetlinks.json`.
- **Web loading:** `public/index.html` paints the app's background for light and dark and a logo before any JavaScript runs, so a dark-mode visit no longer flashes white. On the web the editor (Tiptap, KaTeX, highlight.js) is a separate chunk loaded when a note opens, and highlight.js ships 11 common languages instead of lowlight's `common` set.
- **The web app opens offline** (`public/sw.js`): the data was already on the device, but the page was not. After the first visit a service worker saves the app's files, following the references between scripts so the editor and every screen are included. Pages are asked from the network first, so a deploy shows at the next visit; after 3.5 s without an answer the saved copy opens. Files with a hash in their name come from the cache. A new release replaces the saved one only once all of it has arrived, and the previous one's files stay for tabs still open on it.
- **Content Security Policy** in `public/_headers`: scripts and connections only from the app's own origin and the sync server, no framing, no plugins.

## Future work

- Per-member removal: rotate the group secret.
- Image uploads to R2 instead of inline base64 for very image-heavy groups.
- Background sync on Android (it syncs while the app is open today).
- Import and export: Anki `.apkg` and Markdown.
