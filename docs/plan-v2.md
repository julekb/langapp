# Language learning app plan v2

> Copy of the [Claude Doc](https://claude.ai/artifact/QWUJqixpJ2TdedVHW6GGpf), which is the source of truth. Mockups: https://claude.ai/code/artifact/c2dd6535-3637-461f-b8e7-78529b798b47

Dec 18, 2026 · @julek

## Goal

A personal Spanish-first learning app for your Mac and phone, with no server and no login. It learns from your class notes in Google Docs, syncs through your Google Drive, and uses AI (Claude first) only where it helps. Vocab review needs none.

## Decisions

| Topic | Decision |
| --- | --- |
| Language | Set in Settings (Spanish first); tutor, exercises and explanations adapt to them |
| AI | Pluggable providers (Claude first), a model per task; none for vocab |
| Speech | Browser built-in only; pronunciation feedback without scores |
| Notes | No fixed format; Claude works out the structure |
| Users and hosting | No login, no server. GitHub Pages serves the files; Google Drive syncs your data |
| Platform | One web app (PWA) installed on Mac and phone. On Mac, install it from Chrome for reliable voice. Hands-free works with the screen on. |
| Check-in | On demand only, no notifications |
| Building | Together, with the stack below |

## Features

Three modes, one per way of practicing.

| Mode | How it works | AI |
| --- | --- | --- |
| Flashcards | Vocab cards with FSRS reviews: see, hear or say the word. Spoken answers mark words the app heard differently. | No |
| Writing | Write answers or short texts and get corrections, including grammar exercises: fill the gap, transform, fix the error. | Yes |
| Conversation | Text or voice chat with a tutor, hands-free if you like. Pick a topic below or type your own, e.g. “quiero practicar el subjuntivo”. | Yes |

**Conversation topics:**

- **Vocab:** use words that are due or come from one class.
- **Grammar:** practice a chosen topic, e.g. the subjunctive.
- **Last class:** review what your latest class covered.
- **Check-in:** short quiz on what you learned, then next steps.

**In the background:** notes import (reads your Google Doc and proposes words and topics for you to approve) and Settings (language, native language, level, AI provider and models, API key).

## Architecture

Everything runs in the browser on each device; there is no backend.

*Diagram: No server: the app runs on your devices and syncs through Google Drive (architecture · 6 parts in the app, 3 outside services, static hosting)*

| Layer | Choice |
| --- | --- |
| App | SvelteKit (TypeScript) PWA, installed on Mac and phone |
| Hosting | GitHub Pages (free); its address is added to your Google Cloud setup |
| Data | SQLite in the browser, synced as a file in your Google Drive |
| Reviews | ts-fsrs |
| AI | Provider adapters; e.g. Claude Sonnet for chat, Haiku for summaries |
| Speech | Browser speech recognition and text-to-speech |

## Roadmap

1. Mockups approved
2. MVP without AI: flashcards with FSRS reviews, Drive sync
3. AI plugged in: notes import, writing with corrections, model per task
4. Conversation with topics, voice and hands-free
5. Easy to run and share

**Future:** a language test that estimates your level (A1–C2) and sets it for you.

## Risks and next steps

**Risks**

- Hands-free needs the app open and the screen on; accepted for now. A locked phone would need a native app later.
- Browser speech is uneven: unreliable on iPhone Safari, off by default in Firefox ([caniuse](https://caniuse.com/speech-recognition)).
- The AI key lives on your devices: set a spending limit, and don’t share the app with your key in it.
- Google access needs a one-time, free Google Cloud setup.

**Next steps**

1. Mockups for the Today, flashcards, writing and conversation screens.
2. Set up the GitHub repo, GitHub Pages and the Google Cloud project.
3. Decide before milestone 5: what to share, and with whom.
