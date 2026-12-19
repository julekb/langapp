# Milestone 3: AI plugged in

Dec 19, 2026 · @julek

Roadmap step 3 of [plan v2](plan-v2.md): notes import, Writing with corrections, a model per task. Claude is the only provider for now, behind a provider interface. Builds on the MVP in [julekb/langapp](https://github.com/julekb/langapp) (live at https://julekb.github.io/langapp/).

## Scope

**In**

- AI core: provider interface, Claude adapter, API key pasted in Settings (kept on the device, never synced), a model per task.
- Settings: AI section (provider, API key with a Test button, model per task, spending-limit note).
- Notes import: paste class notes, or give a Google Doc link. Claude proposes vocab cards and grammar topics; you tick, edit and approve. Approved words become cards; topics are saved.
- Writing tab: exercises (free writing, fill the gap, transform, fix the error) generated from your level, topics and due words; Claude corrects with explanations in your native language. Attempts are saved.
- Today: Writing row live; "From your notes" block with the latest note's topics.

**Out**

- Conversation, voice tutor, check-in (milestone 4). Other AI providers (interface only). Level test.

## Shared context for every task

Read the existing code and `README.md` first and match it (SvelteKit 3, `#lib/...` imports, `resolve()` for links, Svelte 5 runes, look and feel from `docs/mvp-task-plan.md`). UI never touches SQL. One branch and one PR per task; `npm run lint`, `check`, `test` must pass, and add Playwright tests for new screens.

**AI**

- Package `@anthropic-ai/sdk`, in the browser with `dangerouslyAllowBrowser: true`. All AI code in `src/lib/ai/`; nothing else imports the SDK.
- Interface: `AiProvider.complete({ task, system, messages, schema? })`. With a schema, use structured outputs (`output_config: { format: jsonSchemaOutputFormat(schema) }` from `@anthropic-ai/sdk/helpers/json-schema`), then validate the parsed JSON yourself (that helper does not validate).
- Tasks and default models: `notesImport` → `claude-sonnet-5-5`, `writingExercise` → `claude-haiku-5-5`, `writingCorrection` → `claude-sonnet-5-5`. Choices in Settings: `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`. Use these exact ids.
- Don't send `temperature`, `budget_tokens` or `thinking: disabled` (rejected by these models). `max_tokens` 16000.
- Check `stop_reason`: `refusal` and `max_tokens` become typed errors with a plain message. Map 401 to "API key not valid", 429 to "Rate limited, try again", network errors to "Offline".
- API key: `local_meta` key `ai_api_key` (not synced). Model choices: synced `settings` keys.
- Tests mock the SDK; no real API calls in CI.

**Data (new migration, appended to `MIGRATIONS`)**

| Table | Columns | Sync |
| --- | --- | --- |
| `notes` | `id`, `title`, `source` (`paste` or Doc URL), `text`, `class_date`, `created_at`, `updated_at`, `deleted_at` | yes |
| `topics` | `id`, `name`, `summary`, `examples` (JSON array), `note_id`, `created_at`, `updated_at`, `deleted_at` | yes |
| `writing_attempts` | `id`, `kind`, `prompt`, `answer`, `feedback` (JSON), `created_at`, `updated_at`, `deleted_at` | yes |

Add all three to `SYNC_TABLES`. Sync must still work when the Drive file comes from an older schema (run migrations on the remote copy before merging).

## Tasks and order

| Wave | Task | Model | Needs |
| --- | --- | --- | --- |
| 1 | M1 AI core | Sonnet | |
| 1 | M2 Notes, topics, attempts storage + sync | Sonnet | |
| 2 | M3 AI settings | Haiku | M1 |
| 2 | M4 Notes import flow | Sonnet | M1, M2 |
| 2 | M5 Google Doc fetch | Sonnet | |
| 2 | M6 Writing tab | Sonnet | M1, M2 |
| 3 | M7 Today updates | Haiku | M2, M6 |
| 3 | M8 End-to-end checks, docs, release | Sonnet | all |

### M1 AI core

`src/lib/ai/`: provider interface, Claude adapter, error types, task→model resolution from settings, key get/set in `local_meta`, `testKey()` (tiny Haiku call). **Done when:** unit tests cover structured output parsing, each error mapping and model resolution.

### M2 Storage and sync

Migration for the three tables, typed repos (create, update, soft delete, list), add to `SYNC_TABLES`, migrate the remote copy before merge. **Done when:** repo tests pass and a merge test covers the new tables and an old-schema remote.

### M3 AI settings

Settings section "AI": provider (Claude only), API key field (masked, Save, Test, Remove), model picker per task, note: "Set a spending limit in the Claude Console. The key stays on this device." **Done when:** e2e covers save and model change (Test mocked).

### M4 Notes import

Route `/notes/import` (linked from Cards and Today): paste text or Doc link (uses M5 when present, else paste only), optional class date. Claude returns `{ title, words: [{ front, back, part_of_speech, example }], topics: [{ name, summary, examples }] }` in the learner's languages. Review screen: checkbox per item, inline edit, duplicates of existing cards unticked and marked. Approve saves the note, cards (with `card_state`, `source` = class date or note title, tag `notes`) and topics. Notes list at `/notes`. **Done when:** unit tests for prompt building and dedupe; e2e with a mocked provider.

### M5 Google Doc fetch

`src/lib/google/docs.ts`: parse a Doc URL to its id; ask for the extra `https://www.googleapis.com/auth/drive.readonly` scope only when importing (incremental consent); export as `text/plain` via Drive v3 `files/{id}/export`. Clear errors for no access and not found. **Done when:** unit tests for URL parsing and errors; README notes the scope.

### M6 Writing tab

Write tab: pick an exercise kind (free writing, fill the gap, transform, fix the error) and optionally a topic. Claude generates the exercise from level, topics and due words; you answer; Claude returns `{ corrected, ok, mistakes: [{ wrong, right, explanation }], tip }` with explanations in the native language. Show corrections inline; save each attempt; recent attempts list. **Done when:** unit tests for prompts and parsing; e2e with a mocked provider.

### M7 Today

Writing row opens the Write tab (no longer "coming soon"); "From your notes" block with the latest note's topics, each opening Write with that topic. Hidden when there are no notes. **Done when:** e2e covers both states.

### M8 Release

Full e2e pass, README (AI setup, key safety, Doc scope), merge, confirm the Pages deploy is green and the live site loads.

## How the work runs

An orchestrator runs the waves with one agent per task, reviews and merges each PR, then starts the next wave. Problems and open questions go in [milestone-3-notes.md](milestone-3-notes.md).
