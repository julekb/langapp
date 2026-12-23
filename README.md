# Langapp

Spanish flashcard PWA (FSRS reviews, SQLite in the browser, synced through Google Drive). Live at https://julekb.github.io/langapp/.

Plans: [docs/plan-v2.md](docs/plan-v2.md), [docs/refactor-plan.md](docs/refactor-plan.md) and [docs/mvp-task-plan.md](docs/mvp-task-plan.md).

## Run locally

Needs Node 22+.

```sh
npm ci
npm run dev        # http://localhost:5173
```

## Scripts

| Script             | What it does                                             |
| ------------------ | -------------------------------------------------------- |
| `npm run check`    | Type check (svelte-check)                                |
| `npm run lint`     | Prettier check and ESLint (`npm run format` fixes style) |
| `npm test`         | Vitest unit tests                                        |
| `npm run test:e2e` | Playwright tests (builds and previews the app first)     |
| `npm run build`    | Static build into `build/`                               |

## Environment variables

Copy `.env.example` to `.env` for local use.

| Variable    | Where              | Purpose                                                                                                                              |
| ----------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `BASE_PATH` | CI sets `/langapp` | URL base path. Leave empty locally. To try the Pages build: `BASE_PATH=/langapp npm run build && BASE_PATH=/langapp npm run preview` |

## Google sign-in (T10)

Code is in `src/lib/google/`: `googleAuth` (token model, in-memory token, silent refresh) and `drive` (find, download, create, update the `langapp.sqlite` file in the app's `langapp` Drive folder). Without a client ID pasted in Settings, Connect Google asks you to paste one.

To check it by hand, put the client ID in `.env`, run `npm run dev`, open http://localhost:5173/dev/google (dev only), tap Connect, then Upload and download test file.

## Google setup

Sync stores `langapp.sqlite` in a `langapp` folder in your Drive. After Connect Google the app finds that folder or creates it, so there is nothing to pick. The app uses the `drive.file` scope, so it only sees files it creates. Nothing Google-related is set in the build: you paste the client ID into the app, and it stays on that device.

1. In Google Cloud, create a project.
2. Enable the **Google Drive API**, and the **Google Docs API** if you will import Google Docs.
3. OAuth consent screen: External, Testing, add your Google account as a test user, scope `drive.file`, and `documents.readonly` if you will import Google Docs.
4. Create an OAuth client (Web application) with authorized JavaScript origins `https://julekb.github.io` and `http://localhost:5173`. Copy the client ID.
5. In the app: Settings, Google, paste the client ID, Save. Then Connect Google. Repeat on each device; they all use the same `langapp` folder.

Staying signed in: the app remembers that you connected and your account email, and keeps the 1-hour token across restarts. On Mac and other browsers it gets a new token silently when the old one expires. On iPhone, Safari blocks Google's cookies, so a silent refresh can't work: the app never blocks on it. Changes are saved on the device, a small "Sync paused · Reconnect" badge appears, and sync runs again on open (while the token is valid), on Reconnect and on Settings, Reconnect and sync. So expect at most one tap per session on iPhone. Silent requests that Google never answers give up after 20 seconds. You also need to tap Reconnect when you were signed out of Google, revoked access, or cleared the app's data.

To end the 7-day sign-in limit, move the OAuth consent screen from Testing to **In production** in Google Cloud (OAuth consent screen, Publish app). With only the `drive.file` scope Google doesn't require verification for that; you may still see an "unverified app" warning on the Doc import prompt.

Only Google accounts you added as test users can sign in while the consent screen is in Testing.

Importing a Google Doc: paste the Doc link on Import notes and tap Fetch doc. The app reads the Doc with the Google Docs API (`docs.googleapis.com/v1/documents/{id}`) and asks for the extra `https://www.googleapis.com/auth/documents.readonly` scope only the first time, not at sign-in. Sync keeps using `drive.file`. No Picker is used. If you untick the permission, or the Docs API is off, the import page says so and offers Reconnect. Settings, Google has the click-by-click setup steps. While the consent screen is in Testing, Google shows a "Google hasn't verified this app" warning on that prompt: choose Advanced, then Continue. This is expected with your own client ID.

## Review

Review uses the whole screen (no tab bar). Undo (button or `U`) takes back grades of the current session one by one, also from the end screen: the card gets its previous state back and that review log is removed. A log that another device already received can come back with a sync. Edit card, after the answer is shown, changes front, back and example without leaving the session. Code: `src/lib/review/`.

## AI

All AI code is in `src/lib/ai/` and is the only place that imports `@anthropic-ai/sdk` (Claude is the only provider). The API key is pasted in Settings and kept in `local_meta` (this device only, never synced); model choices per task (`aiModel.<task>`) and `aiProvider` are synced settings. Defaults: notes import, writing correction and finding duplicates use `claude-sonnet-5-6`, writing exercises use `claude-haiku-5-5`.

```ts
const ai = await getAiProvider(); // throws AiError('no-key') without a key
const out = await ai.complete<MyShape>({ task: 'notesImport', system, messages, schema });
```

Failures are `AiError` with a `code` and a user-safe `message`.

Faking the provider (no real API calls in tests):

- Unit tests: `setAiProviderForTests(fake)` (and `setAiProviderForTests(null)` to restore).
- Playwright: `page.addInitScript(() => { window.__langappFakeAi = { complete: async () => ..., stream: async function* () { ... } }; })`. The hook is only honoured in dev and when built with `VITE_E2E=1` (the Playwright config does this), never in the deployed build.

## Duplicate cards

Cards, Find duplicates sends the front and back of every card to Claude (300 per request) and shows groups that teach the same word twice. You pick the card to keep in each group, then remove the rest in one go, with Undo. The kept card gets the best review progress of the group, all tags, and any example, pronunciation or part of speech it was missing. "Not duplicates" is remembered (synced setting `notDuplicates`). If Claude can't be reached, cards with the same front are still shown. Code: `find-duplicates.ts` and `merge-duplicates.ts` in `src/lib/cards/`.

## Talk (conversation)

The Talk tab is a tutor chat: pick a topic (Vocab, Grammar, Last class, Check-in, or your own text), and replies stream in. Code is in `src/lib/talk/` (prompts, chat flow, summary, check-in material) and `src/routes/talk/`. Conversations and their messages are synced (`conversations`, `conversation_messages`). The tutor starts a reply with one line per mistake, `[[wrong => right]]` (at most 2). Replies are stored as received; `splitReply()` in `corrections.ts` takes the marks out before a reply is shown, spoken or summarised, and the chat shows them under your message. Finish gives a summary (mistakes, new words, next steps) and lets you add new words as cards (tag `talk`). Conversation, summary and check-in use `claude-haiku-5-5` by default; change them in Settings. Only the last 30 messages are sent with each reply, to keep cost down.

Voice (`src/lib/speech/`): one round button in the chat (Mic when the field is empty, Send when there is text, Stop while listening or while the tutor answers), spoken replies, and hands-free mode (listen, send, speak, repeat until Stop). Hands-free keeps the screen on with the Wake Lock API and needs the app open. Voice works best in Chrome (on Mac, install the app from Chrome). Speech recognition is off in Firefox and unreliable in iPhone Safari; without recognition there is no Hands-free and the round button only sends. Voice options are in Settings, Voice.

## Storage

The database lives in OPFS, with a copy in IndexedDB for when OPFS can't open (seen on iOS), and memory only as a last resort. On start the app asks for persistent storage (`navigator.storage.persist()`). Settings, Data shows where data is, whether the browser keeps it, and the last Drive backup. Today warns when the app runs from memory or Drive hasn't synced for 3 days. Every change is pushed to Drive about 8 seconds later (`src/lib/sync/after-change.ts`), so Drive stays a full backup. Restoring a backup file (Settings, Data) counts as an edit made now, so other devices follow at their next sync; the review history is kept, and so is anything another device added that this one never received. On iPhone, Today nudges you to Add to Home Screen, because Safari can clear the data of sites that are not installed and not opened for 7 days. Code: `src/lib/storage/`.

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml` (lint, check, unit tests, Playwright e2e, build, deploy to GitHub Pages). Pull requests run the same checks in `.github/workflows/ci.yml`. One-time: in the repo settings, Pages, set Source to GitHub Actions.

## Notes for developers

- SvelteKit 3: config is in `vite.config.ts`; import app code with `#lib/...` (not `$lib`). Resolve links with `resolve()` from `$app/paths`.
- Static SPA (`ssr = false`); `build/404.html` is a copy of the shell for GitHub Pages.
- The service worker (`src/service-worker/`) precaches the build so the app opens offline.
- Shared UI is in `src/lib/components/ui/` (each file starts with how to use it); colour names and shared classes are in `src/routes/layout.css`. Routes listed in `FULL_SCREEN` in `src/routes/+layout.svelte` have no tab bar.

## Local database (`src/lib/db/`)

SQLite (`@sqlite.org/sqlite-wasm`) runs in a Web Worker on the `opfs-sahpool` VFS; if OPFS is unavailable it falls back to memory (`isMemoryOnly()`). Use it only through `src/lib/db/index.ts`:

```ts
import { getRepos } from '#lib/db/index.js';
const { cards, cardState, reviewLogs, settings, meta } = await getRepos();
```

Add schema changes as a new entry at the end of `MIGRATIONS` in `migrations.ts`. Unit tests use `openTestDb()` from `testing.ts` (in-memory, no worker). `/dev/db` is a manual storage check page.
