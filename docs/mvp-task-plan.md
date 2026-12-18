# MVP without AI: task plan

> Copy of the [Claude Doc](https://claude.ai/artifact/GffVVyxDenHpnSKJFTq3Eb), which is the source of truth. Plan v2 is in [plan-v2.md](plan-v2.md).

Dec 18, 2026 · @julek

The MVP is 12 agent tasks plus one setup step for you: a Spanish flashcard PWA with FSRS reviews, stored in SQLite in the browser and synced as one file in your Google Drive. It follows [plan v2](https://claude.ai/artifact/QWUJqixpJ2TdedVHW6GGpf) (roadmap step 2) and the [phone mockups](https://claude.ai/code/artifact/c2dd6535-3637-461f-b8e7-78529b798b47).

## Scope

**In the MVP**

- Add, edit, delete and search cards by hand, plus bulk import from CSV/TSV (there is no AI notes import yet, so this is how words get in).
- Review screen from the Flashcards mockup: tap to reveal, four grades (Again, Hard, Good, Easy) with the next interval shown on each, progress bar.
- FSRS scheduling with ts-fsrs, a daily new-card limit and a review log.
- Listen (text-to-speech) and Say it (speech recognition that marks words heard differently, no score), only where the browser supports them.
- Today screen with the Flashcards row live; Writing and Conversation rows shown as coming soon.
- Settings: language, native language, level, new cards per day, target retention, Google account, sync status, backup export/import.
- Google sign-in in the browser and sync of the SQLite file through Drive, merging changes from Mac and phone.
- Installable PWA on GitHub Pages that works offline.

**Not in the MVP**

- Anything that calls an AI: notes import, Writing corrections, Conversation, the “From your notes” block on Today, AI provider and API key settings.
- Notifications, multiple users, a server.

## Shared context for every task

Give each agent this section plus its own task. All code goes in [julekb/langapp](https://github.com/julekb/langapp) (empty as of 18 Dec 2026; T1 makes the first commit). Agents should read the existing code before writing and match it.

**Stack**

| Layer | Choice | Notes |
| --- | --- | --- |
| App | SvelteKit + TypeScript, `adapter-static`, SPA mode | No server code. `paths.base` is `/langapp` for GitHub Pages. |
| Hosting | GitHub Pages, deployed by GitHub Actions | Served at `https://julekb.github.io/langapp/`. Pages can’t set custom headers, so nothing may need COOP/COEP. |
| Storage | Official SQLite WASM build (`@sqlite.org/sqlite-wasm`) in a Web Worker, `opfs-sahpool` VFS | This VFS needs no COOP/COEP headers ([SQLite persistence docs](https://sqlite.org/wasm/doc/trunk/persistence.md)). |
| Scheduling | `ts-fsrs` v5 ([npm](https://npmjs.com/package/ts-fsrs)) | Wrap it in one module; nothing else imports it. |
| Google | Google Identity Services token model + Drive REST v3 via `fetch` | Access tokens last about 1 hour and there is no refresh token ([token model guide](https://developers.google.com/identity/oauth2/web/guides/use-token-model)). |
| Speech | `speechSynthesis` and `SpeechRecognition` / `webkitSpeechRecognition` | Feature-detect; hide buttons when missing. |
| Tests | Vitest for logic, Playwright for flows | Every task adds tests for what it builds. |

**Look and feel (from the mockups)**

- Phone-first, 390 px wide reference; system font stack (`-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif`).
- Colours: text `#111111`, secondary text `#6E6E73`, dividers `#E5E5EA`, soft button `#F2F2F7`, primary button `#111111` with white text, background `#FFFFFF`, light chevrons `#C7C7CC`.
- Large title 34 px bold on Today, card word 40 px bold, list rows 64 px tall with a 1 px divider, buttons 50–56 px tall with 12 px radius, touch targets at least 44 px.
- Bottom tab bar with four tabs: Today, Cards, Write, Talk, with thin stroke icons. Write and Talk open a simple coming-soon page in the MVP.
- No emoji, no gradients. Real `<button>` and `<a>` elements, labels on icon-only buttons.

**Data model (SQLite)**

All ids are UUID strings. All times are epoch milliseconds (INTEGER). Every syncable row has `updated_at` and a soft-delete `deleted_at`, so sync can merge rows instead of whole files.

| Table | Columns | Notes |
| --- | --- | --- |
| `cards` | `id`, `front` (Spanish word or phrase), `back` (meaning), `part_of_speech`, `pronunciation`, `example`, `source` (e.g. class date), `tags` (JSON array), `created_at`, `updated_at`, `deleted_at` | Content only. |
| `card_state` | `card_id`, the ts-fsrs `Card` fields (`due`, `stability`, `difficulty`, `elapsed_days`, `scheduled_days`, `learning_steps`, `reps`, `lapses`, `state`, `last_review`), `updated_at` | Match field names to the installed ts-fsrs version. One row per card. |
| `review_logs` | `id`, `card_id`, `rating`, the ts-fsrs `ReviewLog` fields, `reviewed_at`, `duration_ms`, `device_id` | Append-only; never updated. |
| `settings` | `key`, `value` (JSON), `updated_at` | Synced. |
| `local_meta` | `key`, `value` | Not synced: `device_id`, `schema_version`, last sync time, last seen Drive file version. |

**Conventions**

- UI code never touches SQL. It calls typed functions from `src/lib/db/` (cards, reviews, settings).
- Language-specific values (TTS voice, recognition language) come from the language setting, default `es-ES`, never hard-coded in components.
- Config such as the Google OAuth client ID comes from `PUBLIC_` env vars at build time; nothing secret lives in the repo.
- One branch and one PR per task, with a short note in the PR on how to test it.

## Order of work

Tasks run in five waves; everything in one wave can run in parallel once the wave before it is merged.

1. **Wave 1:** T1 Project setup. In parallel, you do U1 Google Cloud setup.
2. **Wave 2:** T2 Local database, T3 FSRS module, T10 Google sign-in and Drive client.
3. **Wave 3:** T4 Card list and editor, T5 Import and backup, T6 Review screen, T9 Settings.
4. **Wave 4:** T7 Listen and Say it, T8 Today screen, T11 Sync engine.
5. **Wave 5:** T12 End-to-end checks and release.

| Task | Needs |
| --- | --- |
| T2, T3, T10 | T1 |
| T4, T5 | T2 |
| T6 | T2, T3 |
| T9 | T2 (Google part of it needs T10) |
| T7 | T6 |
| T8 | T2, T3 |
| T11 | T2, T10, U1 |
| T12 | all |

## Tasks

Each task lists its goal, what to build and when it is done. Hand an agent the shared context above plus one task.

### U1 Google Cloud setup (you)

**Goal:** an OAuth client the app can use to reach your Drive. Needs your Google account, so an agent can’t do it.

- Create a Google Cloud project. Note its **project number** (Dashboard, Project info).
- APIs & Services, Library: enable **Google Drive API** and **Google Picker API**.
- OAuth consent screen: External, Testing mode, add your own Google account as a test user. Scope: `https://www.googleapis.com/auth/drive.file` (the app only sees files it creates or you pick; it is a non-sensitive scope).
- Credentials, Create credentials, OAuth client ID, type Web application. Authorized JavaScript origins: `http://localhost:5173` and `https://julekb.github.io` (origin only, no `/langapp` path).
- Credentials, Create credentials, API key. Restrict it: HTTP referrers `https://julekb.github.io/*` and `http://localhost:5173/*`, API restriction: Google Picker API.
- In julekb/langapp (Settings, Secrets and variables, Actions, Variables) add `PUBLIC_GOOGLE_CLIENT_ID` (client ID), `PUBLIC_GOOGLE_API_KEY` (API key) and `PUBLIC_GOOGLE_APP_ID` (project number). Put the same three in a local `.env`. None are secrets. Re-run the deploy workflow after adding them.
- In the app: Settings, Connect Google, then Choose folder and pick the Drive folder for your data.

**Done when:** the client ID exists and T10 can sign in with it.

### T1 Project setup and deploy

**Goal:** an empty, installable app shell live on GitHub Pages.

- SvelteKit + TypeScript with `adapter-static` (SPA fallback `index.html` and a `404.html` copy for Pages), `paths.base` from an env var (`/langapp` in CI, empty locally). First commit on `main` in julekb/langapp; turn on Pages with GitHub Actions as the source.
- ESLint, Prettier, Vitest, Playwright; `npm run check`, `test`, `build` scripts.
- PWA: web manifest (name, icons, `display: standalone`, theme `#FFFFFF`) and a service worker that precaches the build so the app opens offline.
- App shell: global styles with the colours and type from the shared context, and the bottom tab bar with Today, Cards, Write, Talk routes (all placeholder pages; Write and Talk say coming soon).
- GitHub Actions: on push to `main`, run check, tests and build, then deploy to Pages.
- README: how to run locally, required env vars.

**Done when:** the Pages URL opens the shell, it installs to the home screen on iPhone and from Chrome on Mac, and it opens offline after the first visit.

### T2 Local database

**Goal:** a typed, persistent SQLite store that the rest of the app uses.

- Run `@sqlite.org/sqlite-wasm` in a dedicated Web Worker with the `opfs-sahpool` VFS; talk to it through a small promise-based message API.
- Schema and numbered migrations for the tables in the shared context; store `schema_version` and a generated `device_id` in `local_meta`.
- Typed repositories in `src/lib/db/`: cards (create, update, soft delete, get, list with search and tag filter), card state (get, save), review logs (append, list by card), settings (get, set).
- Every write sets `updated_at`; deletes set `deleted_at` and list queries skip deleted rows.
- Functions to export the whole database as bytes and to open a second database from bytes (T5 and T11 need these).
- If OPFS is unavailable (e.g. private browsing), fall back to an in-memory database and expose a flag so the UI can warn that data won’t be kept.

**Done when:** unit tests cover each repository and migrations; data survives a page reload in Chrome and iPhone Safari.

### T3 FSRS module

**Goal:** all scheduling logic in one pure, tested module.

- `src/lib/srs/` wrapping ts-fsrs: create the initial state for a new card; given a state, a rating and a time, return the new state plus a review log row; preview the next interval for all four ratings.
- Format intervals for buttons the way the mockup shows: “1 min”, “10 min”, “2 days”, “4 days”, “3 mo”.
- Queue builder: given now, the settings (new cards per day, default 20; target retention, default 0.9) and the reviews done today, return the session queue: due learning cards first, then due review cards, then new cards up to the daily limit. “Today” uses the device’s local midnight.
- No database or UI code here; it takes plain objects.

**Done when:** tests cover each rating from each card state, the queue order, the daily new limit, and a day boundary.

### T4 Card list and editor

**Goal:** add and manage cards by hand on the Cards tab.

- Cards tab: a Review button with the due count at the top (links to T6’s screen), then a searchable list of cards (front, back, due date) with a tag filter.
- Add/edit form: front, back, part of speech, pronunciation, example, source, tags. Front and back are required. Saving a new card also creates its `card_state` with T3’s initial state (until T3 lands, a stub is fine).
- Delete with an undo toast (soft delete), no confirm dialog.
- Follow the mockup’s list style: 64 px rows, dividers, chevrons.

**Done when:** a Playwright test adds, edits, searches and deletes a card, and it survives reload.

### T5 Import and backup

**Goal:** get many words in at once and keep a manual backup.

- Import CSV or TSV from a file or pasted text. First row may be a header; let the user map columns to card fields. Show a preview with the row count and any rows that will be skipped (missing front or back) before saving.
- Skip duplicates by matching `front` (case and accent sensitive, trimmed) and say how many were skipped.
- Optional tag for the whole import, e.g. the class date.
- Export: download the whole SQLite file, and download cards as CSV. Import of a SQLite backup replaces local data after a confirm step.
- Lives under Settings, with an Import button on the Cards tab too.

**Done when:** tests cover parsing (quotes, commas inside fields, UTF-8 accents and ñ), duplicates, and a backup round trip.

### T6 Review screen

**Goal:** the review flow from the Flashcards mockup.

- Top bar: Close (back to where you came from) and “7 of 24”; thin progress bar under it.
- Card front: word (40 px bold), part of speech and pronunciation under it. Tap the card or press Show answer to reveal.
- Revealed: meaning (22 px semibold), example, and the source line (“From your class on 16 Dec”) when present.
- Four grade buttons in a row with T3’s interval preview under each; Good is the dark primary button.
- Grading saves the new card state and a review log in one transaction, then shows the next card. Record time spent per card in `duration_ms`.
- Keyboard on Mac: Space reveals, 1–4 grade.
- End screen: number reviewed and when the next card is due, with a Back to Today button. Empty state when nothing is due.
- Leave room for T7’s Listen and Say it buttons under the word.

**Done when:** a Playwright test reviews a seeded deck to the end and the stored states match T3’s output.

### T7 Listen and Say it

**Goal:** hear and say the word on the review screen, with no AI.

- Listen: `speechSynthesis` with a voice for the language setting (prefer a local voice for `es-ES`, fall back to any `es-*`). Hide the button if no voice exists.
- Say it: `SpeechRecognition` / `webkitSpeechRecognition` in the language setting. Compare the transcript with the front word after lower-casing and trimming punctuation; keep accents. Show what the app heard and mark words that differ. No score, as the plan says.
- Hide Say it where recognition is missing (e.g. Firefox) and show a short note once if recognition fails on iPhone Safari.
- Put the speech code in `src/lib/speech/` so Conversation can reuse it later.

**Done when:** unit tests cover the word comparison; manual check on Mac Chrome and iPhone Safari is noted in the PR.

### T8 Today screen

**Goal:** the Today mockup with the parts that work without AI.

- Header: today’s date (“Friday 18 December” style, device locale) and “Spanish · B1” from settings, linking to Settings.
- Your plan: Flashcards row with the number of cards in today’s queue and an estimated time; it shows Done (struck through) when the queue is empty. Writing and Conversation rows are shown greyed with “Coming soon” and are not tappable.
- Continue button goes to the review screen; hidden when everything is done.
- Leave out “From your notes” (needs AI notes import).
- A small sync status line (last synced, or offline) once T11 lands; until then leave a slot for it.

**Done when:** a Playwright test shows the right count with a seeded deck and Done after reviewing.

### T9 Settings

**Goal:** one Settings page for the MVP options.

- Study: language (Spanish only for now, stored as a code), native language, level (A1–C2), new cards per day, target retention (0.80–0.97).
- Google: Connect / Disconnect button and signed-in email, using T10. Sync status and a Sync now button from T11.
- Data: T5’s import, export and backup restore; a warning when T2 runs in memory only.
- About: app version (build commit hash).
- Changes save at once into `settings`.

**Done when:** settings persist across reloads and the FSRS queue uses the new values.

### T10 Google sign-in and Drive client

**Goal:** a small, tested layer to authorize and read and write one file in Drive.

- Load the Google Identity Services script; use `initTokenClient` with the `drive.file` scope and `PUBLIC_GOOGLE_CLIENT_ID`.
- First connect shows Google’s consent popup from a button tap. After that, request new tokens silently (`prompt: ''`) when the token is about to expire or a call returns 401; if that fails, show a Reconnect prompt instead of failing silently.
- Keep the token in memory only. Remember in `local_meta` that the user connected, so the app knows to try silent auth on start.
- Drive client using `fetch` against REST v3 in the folder the user picked (Google Picker, folder id kept in `local_meta`): find the file by name (`langapp.sqlite`), download bytes, create, update with multipart upload, and read metadata (`id`, `version`, `modifiedTime`).
- Wrap errors in clear types: offline, auth needed, rate limited (retry with backoff), not found.

**Done when:** unit tests cover the client with a mocked `fetch`; a manual check with your client ID uploads and downloads a test file.

### T11 Sync engine

**Goal:** Mac and phone stay in step through one SQLite file in Drive, without losing reviews.

- Sync steps: read the Drive file’s metadata; if its `version` differs from the last seen one, download it and open it as a second database (T2); merge; upload the merged file; store the new `version` and sync time.
- Merge rules: `cards`, `card_state` and `settings` rows by id, newest `updated_at` wins (deletes are rows with `deleted_at`, so they merge too); `review_logs` are the union by id.
- If the remote version changed again between download and upload, start over (at most 3 tries).
- Run sync on app start, after a review session ends, when the app goes to the background (`visibilitychange`), and from Sync now. Never block the UI; skip quietly when offline or not connected.
- First sync on a new device with an empty local database just takes the remote file.
- Expose a status store for T8 and T9: idle, syncing, synced at time, offline, needs reconnect, error.

**Done when:** tests simulate two devices editing and reviewing offline, then syncing in both orders, and end with the same data and every review log kept.

### T12 End-to-end checks and release

**Goal:** the MVP is live and checked on both devices.

- Playwright suite for the main path: import CSV, review, edit a card, change settings, reload.
- Manual checklist run on Mac (Chrome, installed) and iPhone (Safari, added to home screen): install, offline open, review, Listen, Say it, connect Google, sync both ways.
- Fix what fails, deploy to Pages, tag `v0.1.0`, update the README with setup steps including U1.

## Open questions

- Should plan v2 and this task plan also be committed to julekb/langapp (for example under `docs/`) so agents find them in the repo?
- Is last-edit-wins per card fine when the same card is reviewed on both devices before a sync? Both review logs are kept either way; only the card’s schedule takes the later review.
- Do you want a starter deck (for example 100 common Spanish words) bundled for testing, or only your own imports?
