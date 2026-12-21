# Refactor and UI refresh plan (0.4.17 and 0.5.0)

Dec 21, 2026 · @julek

Source: the 0.4.16 review and the picks made there. Wave 1 ships as **0.4.17** (fixes and shared code), wave 2 as **0.5.0** (new screens).

**Not in this plan** (skipped in the review): S2 second tab, U7 Settings redesign, U8 Mac layout, U9 dark mode. C6 (split Settings) and C7 (live refresh) had no pick, so they wait too.

## Order

```mermaid
graph LR
  subgraph W1[Wave 1 · 0.4.17]
    A[A · S1 then C2 then S3<br/>sync and restore]
    B[B · C4 + S5<br/>speech in review]
    C[C · C1 + C3<br/>add cards, today queue]
    D[D · S4<br/>check-in back button]
    E[E · C5 + U6<br/>shared UI, Write colours]
  end
  subgraph W2[Wave 2 · 0.5.0]
    F[F · U1 Today]
    G[G · U2 Review]
    H[H · U3 Cards]
    I[I · U4 Talk]
    J[J · U5 Conversation]
  end
  C --> F
  D --> F
  E --> F
  B --> G
  E --> G
  C --> H
  E --> H
  D --> I
  E --> I
  E --> J
```

Agents in one wave run at the same time and own different files.

| Agent | Tickets | Model | Why this model |
| --- | --- | --- | --- |
| A | S1, C2, S3 | Opus | A mistake here loses data |
| B | C4, S5 | Sonnet | |
| C | C1, C3 | Sonnet | |
| D | S4 | Haiku | Small and clear |
| E | C5, U6 | Sonnet | |
| F, G, H, I | U1, U2, U3, U4 | Sonnet | |
| J | U5 | Opus | Must not break the iPhone voice code |

## Rules for every ticket

- Read `README.md` and the files named in the ticket first. Match the code around you. Import app code with `#lib/...`.
- Change only the files your agent owns, plus their tests. If you need another file, keep that change minimal and say so in your report.
- Do not change the version in `package.json`; the integrator does. Do not push or open pull requests: commit locally, one commit per ticket, message `<ticket>: <what changed>`.
- Never edit an applied migration. No new dependencies. No real AI, Google or speech calls in tests.
- Never skip, disable or weaken a test to get green. When a screen changes on purpose, update its e2e test to check the new behaviour.
- Existing user data must keep working.
- Done means: `npm run lint`, `npm run check`, `npm test` and the e2e specs for your screens pass (`E2E_PORT=<yours> npx playwright test --trace off e2e/<spec>`).
- Update the README section when what it says is no longer true.

## Wave 1

### S1 Sync settles after receiving changes (agent A)

**Problem.** `attempt()` in `src/lib/sync/engine.ts` returns early when there is nothing to upload (`if (!dirty)`). It stores the sync time but not the Drive version or the upload marker. The received rows then look like local changes, so `syncAfterChanges` syncs again about every 8 seconds and downloads the whole file each time. This happens on a new device and on an existing one.

**Do.**
- After a download that needs no upload, remember the remote version, and make sure the rows just received do not count as local changes.
- Edits made on this device while a sync runs must still be uploaded by the next sync.
- A device whose clock is some minutes ahead must not cause a loop on the other device.
- A merge that changes nothing should not notify write listeners.

**Tests.** Two devices with `syncAfterChanges` running and a short delay: after one device receives changes and nobody edits, there is at most one more check and no more downloads or uploads. Cover a new device, an existing device, a clock 5 minutes ahead, and an edit made during a sync.

**Files.** `src/lib/sync/*`, `src/lib/db/db.ts`.

### C2 One list of synced tables (agent A, after S1)

**Problem.** `SYNC_TABLES` in `sync/merge.ts` and `DATA_TABLES` in `transfer/backup.ts` are kept by hand. Forgetting one loses data in restores.

**Do.** One list in `src/lib/db/`, used by both.

**Tests.** A test that reads `sqlite_master` of a migrated database and fails when a table (other than `local_meta` and SQLite's own) is missing from the list.

### S3 A restored backup survives sync (agent A, after C2)

**Problem.** Restored rows keep their old `updated_at`, so the next sync brings the newer Drive rows back.

**Do.**
- When the *user* restores a backup, treat it as an edit made now: restored rows get a new `updated_at`; rows that exist now but not in the backup are soft deleted where the table has `deleted_at`. Other rows without `deleted_at` stay.
- Review logs are append-only: keep the present ones and add missing ones from the backup.
- A *new device* taking the Drive file must keep the original dates (`engine.ts` uses the same function today).
- Restoring still happens in one transaction and `local_meta` is kept. The screen text on Settings, Data should say that other devices will follow the restore.

**Tests.** Device A restores an old backup, both devices sync in either order: both end with the backup's content, and a card added after the backup is gone on both. Restore without Google still works.

**Files.** `src/lib/transfer/backup.ts`, `src/routes/settings/data/+page.svelte`, sync tests.

### C4 One speech listener (agent B)

**Problem.** "Say it" in review uses `speech/recognition.ts`. The iPhone fixes since 0.4.2 are only in `speech/listen.ts`, which Talk uses.

**Do.** Use `listen()` for "Say it", started synchronously inside the tap (iPhone needs that). Keep the heard-words comparison and the messages; show one clear note for errors and none for no-speech or aborted. Leaving the card or the page aborts listening. Then delete `listenOnce` and move `recognitionSupported()` next to `listen()`. Do not change how `listen()` behaves.

**Tests.** Existing speech tests pass; add an e2e with a fake `webkitSpeechRecognition` for Say it (see `e2e/talk-voice.spec.ts`).

**Files.** `src/lib/speech/*`, `src/routes/review/+page.svelte` (script part).

### S5 Review shows the card at once (agent B)

**Problem.** `start()` in `routes/review/+page.svelte` waits for `findVoice()` (up to 1.5 s) before `loading` becomes false.

**Do.** Show the first card as soon as the queue is loaded. Look for the voice afterwards and add Listen when it is found. A voice error must not break the review.

**Tests.** e2e: with `speechSynthesis.getVoices()` returning nothing, the first card is visible in well under a second after the queue is ready.

### C1 One way to add cards (agent C)

**Problem.** Four places create a card and its schedule: `createCard`, `saveImport`, `approveImport`, `addWordsAsCards`. They disagree about duplicates, and two can stop halfway.

**Do.**
- Add `addCards(db, inputs, options)` in `src/lib/cards/` that creates cards with their initial state in one transaction and returns what was added and what was skipped as duplicate.
- One duplicate rule, exported for previews: trim, collapse spaces, ignore upper and lower case, keep accents (`si` and `sí` differ). It also catches duplicates inside the same batch.
- Use it in all four places. Notes import saves the note, topics and cards in one transaction, so it is all or nothing.
- Adding by hand: if the word exists, show "You already have this card" with the choice Add anyway. Editing a card is never blocked.
- Delete the old duplicate helpers.

**Tests.** The rule; rollback when one insert fails; each caller; e2e for the hand-added duplicate.

**Files.** `src/lib/cards/*`, `src/lib/transfer/import.ts`, `src/lib/notes/*`, `src/lib/talk/summary.ts`, `src/routes/cards/edit/+page.svelte`, `src/routes/import/+page.svelte`, `src/routes/notes/import/+page.svelte` (script parts).

### C3 One queue for today (agent C)

**Problem.** `dueCount()` in `cards/service.ts` and `loadSession()` in `review/session.ts` each build today's queue, with their own `toSrs`. They disagreed until 0.4.15.

**Do.** One `todayQueue()` in `src/lib/review/`, used by the Cards tab, Today and Review. One `toSrs`. A card without a state row counts as new everywhere.

**Tests.** The Cards number equals the review session length, including a card without a state row and the daily new-card limit.

**Files.** `src/lib/review/session.ts`, `src/lib/cards/service.ts`.

### S4 Back leaves a check-in (agent D)

**Problem.** Today links to `/talk?kind=checkin`, which starts a conversation and navigates on. Going back returns to that address and starts another one.

**Do.**
- When the check-in starts by itself, replace the history entry (`replaceState: true`), so Back returns to Today. Starting from a button on Talk keeps normal history.
- Add `latestOpenConversation()` to `src/lib/talk/store.ts`: the newest live conversation without a summary that has at least one message from the learner, with its title, message count and time of the last message; null when there is none. Wave 2 uses it.

**Tests.** e2e: Today, Check-in, Back shows Today and History has one conversation. Unit tests for `latestOpenConversation()`.

**Files.** `src/routes/talk/+page.svelte` (script part), `src/lib/talk/store.ts`.

### C5 Shared UI parts (agent E)

**Problem.** Every page styles its own rows, fields, buttons and errors, with three different reds.

**Do.**
- Colour names in `src/routes/layout.css`: keep the present ones, add `--danger: #b3261e` and `--success: #1f6f43`. Replace every hard-coded red with `--danger`.
- Components in `src/lib/components/ui/`, small and documented with one comment each: `Icon` (the icons used in the mockups), `Row` (title, sub line, trailing text or chevron; link or button), `Chip` (selected state), `Notice` (error or info, `role`), `Sheet` (bottom sheet using `<dialog>`: closes on Escape and backdrop, keeps focus inside, respects reduced motion), `Toast` (message and one action).
- `routes/+layout.svelte`: a list `FULL_SCREEN` of route paths, empty for now, where the tab bar is hidden and `--tabbar-height` is 0. The Sync paused badge stays visible there without covering a page header.
- Do not redesign pages other than Write. The next wave uses the parts.

**Tests.** e2e for the sheet can wait for the first screen that uses it. All present e2e tests pass.

**Files.** `src/routes/layout.css`, `src/routes/+layout.svelte`, `src/lib/components/ui/*`. Red replacements everywhere except pages owned by agents B, C and D: list those in your report.

### U6 Write: same layout, new colours (agent E, after C5)

**Pick note:** "I like the old design but make the colors match the new app."

**Do.** Keep the present layout and order of Write. Use the shared parts and colour names: exercise types and topic look like the new chips and fields, wrong words in `--danger` with a line through, right words in `--success`, the error uses `Notice`. No step-by-step flow, no moved buttons.

**Tests.** `e2e/writing.spec.ts` passes without changes to what it checks.

## Wave 2

Every screen has mockup pictures; the integrator gives the path. Match layout, wording and order. Use the shared parts from C5 and the app's own colour names. Real data replaces the sample data; think about the empty, loading and error states, long words and a 320 px wide phone.

### U1 Today: next step first (agent F)

**Do.**
- Header: Today, with "Spanish · A1 ›" linking to Settings.
- A dark "Next up" card: "24 cards to review", "About 8 min", Start review. When reviews are done: "Reviews done" and the best next step (continue the open conversation, else write). With no cards at all: "Add your first words" with a link to import notes and one to add a card. Never "Done" for an empty deck.
- "Then" rows: Writing ("Last time: 2 mistakes", "Last time: correct", or "Short exercise with corrections"), Conversation ("Continue “title”" when `latestOpenConversation()` finds one, opening that chat; otherwise "Practice speaking"), Check-in ("Five quick questions").
- "Your words": one line with total and new this week, a thin bar for known, learning and new, and their numbers. Remove the growth chart and code only it used.
- "From your last class": topic chips; a tap opens a sheet with Write about it and Talk about it.
- Storage warning, Home Screen hint and sync line stay.

**Files.** `src/routes/+page.svelte`, `src/lib/today/*`, `src/lib/components/WordsCard.svelte`, `e2e/today.spec.ts`.

### U2 Review: full focus (agent G)

**Do.**
- Add `/review` to `FULL_SCREEN`. Top row: close, progress bar, Undo.
- Undo takes back the last grade in this session, more than once if tapped again, also from the end screen: one transaction restores the previous card state (with a new `updated_at`) and removes that review log. The card comes back with its answer shown. If another device already received the log it may return; that is accepted.
- The example shows the word in bold when it can be found in it.
- Edit card, after the answer is shown: a sheet with front, back and example; saving updates the card on screen and keeps the place in the session.
- Keyboard: Space, 1 to 4 stay; `U` for undo. Keys do nothing while the sheet is open.

**Tests.** Unit: grade, undo and grade again gives the same state as grading once, and one log. e2e: undo, undo from the end screen, edit.

**Files.** `src/routes/review/+page.svelte`, `src/lib/review/*`, `src/routes/+layout.svelte` (one line), `e2e/review.spec.ts`.

### U3 Cards: clean header, quick filters (agent H)

**Do.**
- Header: Cards and a round + button. It opens a sheet: New card, From class notes, From a file. The notes list keeps a way in: add the row "Your notes" to that sheet.
- Search field with the number of cards, then chips All, Due, New and Tag. Tag opens a sheet to pick one tag; the chip then shows its name and can be cleared. Due uses the same rule as the review queue's due cards; New means never reviewed.
- Rows without a bin. A tap opens a sheet with the word, meaning, example, Edit and Delete card. Delete keeps the Undo toast.
- "Review 24 due" is a button above the tab bar that does not cover the last row; hidden when nothing is due.
- Search and filter survive opening a card and coming back.

**Files.** `src/routes/cards/+page.svelte`, `src/lib/cards/service.ts`, `e2e/cards.spec.ts`; other specs that use the old header links.

### U4 Talk: choose and start in one tap (agent I)

**Do.**
- Header: Talk and History (the present history page).
- Own topic first: one field and a round start button; Enter starts it.
- "Continue": the open conversation, when there is one, with its time and message count.
- "Ideas for today" rows: Use your due words (with the number, off when none), Your last class (with its title; tells to import notes when there is none), Practice grammar (sheet with topics), Words from a class (sheet with classes), Check-in.
- `?topic=` starts from the grammar sheet with that topic first; `?kind=checkin` still starts at once and Back still works (S4). A problem such as a missing key shows a notice with a link to Settings.

**Files.** `src/routes/talk/+page.svelte`, `e2e/talk.spec.ts` (topic parts).

### U5 Conversation: one input bar (agent J)

**Do.**
- Add `/talk/chat` to `FULL_SCREEN`. Header: back, title, Finish. Finish is off until there is a message.
- One round button: Mic when the field is empty, Send when there is text, Stop while the tutor answers or while listening. Below it Hands-free and Voice on/off. Where speech is not supported there is no mic and the button is Send.
- Keep every iPhone rule: listening starts synchronously in the tap, "Your turn" and Tap to talk in hands-free, screen stays on, stop speech before listening, error texts. Do not change `src/lib/speech/`.
- Corrections under the learner's message: ask the tutor to begin a reply with one line per mistake in the form `[[wrong => right]]` (at most 2, only real mistakes), then the normal reply without correcting again. A pure function splits a stored reply into corrections and text. The text shown, spoken and used in the summary never contains the marks, also while streaming (hide a mark that is still incomplete). Corrections show under the message before the reply. Old conversations and replies without marks look normal. No database change: the reply is stored as received.
- After Finish the summary replaces the input as now, with the shared parts.

**Tests.** Unit: the splitter with none, one, two, broken and half-streamed marks; the prompt. e2e: type and send, correction shown, mic and Send share one button, hands-free, finish.

**Files.** `src/routes/talk/chat/+page.svelte`, `src/lib/components/talk/*`, `src/lib/talk/{prompts,chat,summary}.ts` and a new file for the splitter, `src/routes/+layout.svelte` (one line), chat parts of `e2e/talk.spec.ts`, `e2e/talk-voice.spec.ts`.

## Release

After each wave the integrator merges the agents' commits, runs all checks, sets the version, opens one pull request, merges it when checks pass, and confirms the live site shows the new version.

**Hand test on iPhone after 0.5.0:** Say it in review, one Talk turn by mic, hands-free for three turns, a real AI reply with a mistake in your message, and a sync between iPhone and Mac.
