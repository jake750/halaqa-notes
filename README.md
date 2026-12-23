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

## Try it in 30 seconds

1. Open **[the web app](https://halaqa-notes.fourat750.workers.dev)**, type any name and open the sample note *Cell biology*.
2. Open a second tab at **[the same address with `?profile=b`](https://halaqa-notes.fourat750.workers.dev/?profile=b)** and type another name. To Halaqa it is a second device, with its own local database and identity.
3. In the first tab, open the group, tap **Invite** and paste the link into the second tab. You land straight in the group.
4. Open the same note in both tabs and type. The words, the other person's caret with their name and their selection appear live.
5. Go offline in one tab (DevTools → Network → Offline), edit both, then go back online. Both edits are kept, and the tab that was offline saves an *Offline edits* version first.

## What it does

- **Write together, live.** Everyone in a study group edits the same notes at the same time and sees each other's cursors and names.
- **Works offline.** Every edit is saved on the device first, and the web app itself opens with no connection after the first visit (you can also install it from the browser). Write on the bus with no signal; it merges with everyone else's edits when you reconnect. Nothing is ever lost or overwritten. This is a CRDT (Yjs), not "last write wins".
- **Rich notes.** Headings, lists, checklists, quotes, code blocks with highlighting, LaTeX math (KaTeX) with a live preview, and images (pick, paste or drop them).
- **Arabic and English in the same note.** Each paragraph takes its own direction, so mixed notes read right. The whole interface is available in English or Arabic (full RTL), in light or dark.
- **Version history.** Versions are saved automatically while you write. View any version and restore it. A restore only changes the paragraphs that differ, so a classmate typing elsewhere in the note keeps their words, and a *Before restore* version is saved first.
- **Trash and backups.** Deleted notes go to a trash you can restore from, and the server keeps hourly backups of each group (the last 72 hours in which it was edited) that any member can bring back.
- **Groups with invite links.** No accounts, no passwords. Pick a name, share a link, and your classmates are in. The link opens the Android app directly when it is installed.
- **A recovery link instead of an account.** Your groups and review progress live on your device and are backed up to the server under a secret only your recovery link knows. Open that link on a new phone or browser to get everything back.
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

- **Local-first data:** one Yjs document per study group (notes, members, cards, versions) and one private document per device (your groups, review schedule, settings). Storage is IndexedDB on web and SQLite on Android. The device document is backed up to its own server room, reachable only with the device's recovery link.
- **Sync server:** a Cloudflare Worker that routes each group to its own Durable Object (y-partyserver), which relays updates live and keeps a copy in SQLite. It runs on the free tier and hibernates when idle.
- **Capability links:** the room id is a SHA-256 hash of the invite secret. A socket opens with no secret in the URL and must send the key as its first message; until the hash matches, the server sends it nothing and holds its messages. A group's room never stores its secret; the private backup of your own profile does hold the links of your groups, so your recovery link can bring them back.
- **Server limits:** browser origins are allowlisted, connections are rate-limited per IP, and each group has caps on document size (24 MB), devices (64) and message rate. Saves are incremental (only the new update is written), with a compaction every 200 updates.
- **One editor everywhere:** Tiptap runs in an Expo DOM component, which is a WebView on Android and inline on web, and syncs with the native Yjs document over a small bridge.

The full reasoning, the trade-offs and the diagram are in **[DECISIONS.md](DECISIONS.md)**.

## Tests that prove the hard parts

```bash
npm test          # core, app and sync server (against a real Durable Object in workerd)
npm run typecheck # TypeScript strict across all packages
npm run lint      # ESLint, zero warnings
python scripts/e2e_two_tabs.py http://127.0.0.1:8080   # two browsers, one note, a real sync server
```

- **Convergence:** two and three clients edit the same paragraph offline and exchange updates in random order. A 40-seed fuzz test checks they always end identical. Arabic plus English text is covered.
- **FSRS:** first intervals, the lapse and relearning flow, the desired-retention effect, the daily queue rules, and the stats.
- **Restore:** restoring an old version while a classmate types in another paragraph keeps their words (block diff, not a wipe and rewrite).
- **Sync server:** live relay, an offline phone reconnecting and merging, a late joiner rebuilding an old version, a wrong or missing key getting zero bytes, the server's acknowledgement of what it holds, a big offline catch-up accepted, a large frame sent before the key refused, and a wiped group brought back from a server backup.
- **App layer:** the cached group index wakes only the views that changed, the editor bridge forwards only the open note without gaps, offline edits are flagged until the server acknowledges them, invite and recovery links parse on web and Android, a held key stays under the server's message limit, and cloze cards blank the occurrence you selected.
- **End to end:** two browser profiles join through an invite link, type in the same note both ways, see each other's caret and selection, and wait for the server to acknowledge everything.

CI runs all of this on every push (including the web export and the two-browser test against a local sync server), and builds the Android APK on GitHub Actions.

## Run it locally

Requires Node 20 or newer.

```bash
npm install
npm run web                 # web app at http://localhost:8081
npm run sync:dev            # optional: local sync server on :8787
```

To try two devices on one computer, open a second tab at `http://localhost:8081/?profile=b`. Each profile has its own local database and identity. Create a group in one tab, copy its invite link, and open it in the other.

Android: install the APK from the [latest release](../../releases/latest), or build it yourself with `npx expo run:android` in `apps/app`.

**Updating from 1.1.0 or older:** 1.1.1 is the first APK signed with Halaqa's own key, so Android refuses to install it over an older copy. Once only, with the phone online:

1. In the old app, open **You** and tap **Copy recovery link**. Save the link somewhere outside the app. (1.0.0 has no recovery link: install 1.1.0 over it first.)
2. Uninstall the old app and install the new APK.
3. Open the recovery link to get your groups and review progress back.

Point the app at your own sync server with `EXPO_PUBLIC_SYNC_HOST=your-worker.workers.dev`, and deploy the server with `npx wrangler deploy` in `apps/sync`.

## Known limitations

Honest list of what Halaqa does not do yet, and what it costs.

- **Anyone with an invite link can join a group**, like "anyone with the link" in Google Docs. There is no per-member removal yet; the fix is to rotate the group key (new room, copy the doc).
- **The recovery link is the account.** Whoever holds it can restore your groups and progress, so keep it private. Lose the device without it and your review progress is gone (the group notes stay safe with the group).
- **No end-to-end encryption.** The Durable Object holds each group's document in plain form so it can merge and back it up. The private backup of your profile is stored the same way, with the links of your groups in it.
- **A restore works paragraph by paragraph.** Words typed into a paragraph that did not exist in the restored version are removed with it. They are not lost: the *Before restore* and *Offline edits* versions keep them.
- **Images are stored inside the note** (resized to 1200 px). That keeps them offline and free, but a group with hundreds of photos grows heavy. Uploading to object storage is future work.
- **Opening a note sends the whole group document to the editor once.** After that only that note's changes cross the bridge.
- **Server backups are at most one per hour of editing, and the last 72 are kept.** A group past 24 MB becomes read-only on the server.
- **Android syncs only while the app is open.** There is no background sync.
- **`assetlinks.json` still trusts the public debug key** next to the release key, so links keep opening in 1.1.0. That entry should go once nobody uses 1.1.0.

## Release signing

Since 1.1.1, CI signs the APK with Halaqa's release key (`CN=Halaqa, O=Fourat`), read from the repository secrets. Certificate SHA-256, also listed in [`assetlinks.json`](apps/app/public/.well-known/assetlinks.json):

```
1F:8C:4D:FC:47:89:BC:06:E0:AD:C6:7F:C9:EC:D1:4D:69:85:1E:B4:AD:53:17:05:7C:EA:01:AD:AA:00:4E:6E
```

To check a downloaded APK: `apksigner verify --print-certs Halaqa-<version>.apk`.

The key lives in `~/.android/halaqa-release.keystore`. Every update must be signed with it, so keep a backup of the file and its password. To upload the key to the secrets again (for example after changing its password), run this in PowerShell, from any folder:

```powershell
& "C:\path\to\halaqa-notes\scripts\setup-signing.ps1"
```

It never replaces an existing key. In a fork without a key, it creates one first; point `$repo` at your fork and put your fingerprint in `assetlinks.json`. Without the secrets, CI falls back to the public debug key.

## Project layout

```
packages/core   Shared model: Yjs schema, versions, FSRS scheduling, stats, capability links (+ tests)
apps/sync       Cloudflare Worker + Durable Object sync server (+ integration tests)
apps/app        Expo app for Android and web: screens, editor, local store
```

## Stack

Expo SDK 58 · React Native 0.88 · React 19 + React Compiler · expo-router · Reanimated 4 · Yjs · Tiptap 3 · KaTeX · ts-fsrs (FSRS-7) · Cloudflare Workers + Durable Objects · y-partyserver · Vitest · GitHub Actions
