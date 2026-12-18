# Langapp

Spanish flashcard PWA (FSRS reviews, SQLite in the browser, synced through Google Drive). Live at https://julekb.github.io/langapp/.

Plans: [docs/plan-v2.md](docs/plan-v2.md) and [docs/mvp-task-plan.md](docs/mvp-task-plan.md).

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

| Variable                  | Where              | Purpose                                                                                                                              |
| ------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `BASE_PATH`               | CI sets `/langapp` | URL base path. Leave empty locally. To try the Pages build: `BASE_PATH=/langapp npm run build && BASE_PATH=/langapp npm run preview` |
| `PUBLIC_GOOGLE_CLIENT_ID` | Actions variable   | Google OAuth client ID (used from T10). Not a secret.                                                                                |

## Google sign-in (T10)

Code is in `src/lib/google/`: `googleAuth` (token model, in-memory token, silent refresh) and `drive` (find, download, create, update the `langapp.sqlite` file in the Drive app data folder). Without `PUBLIC_GOOGLE_CLIENT_ID` the app still builds; connecting just fails with an "auth-needed" error.

To check it by hand, put the client ID in `.env`, run `npm run dev`, open http://localhost:5173/dev/google (dev only), tap Connect, then Upload and download test file.

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml` (lint, check, tests, build, deploy to GitHub Pages). One-time: in the repo settings, Pages, set Source to GitHub Actions.

## Notes for developers

- SvelteKit 3: config is in `vite.config.ts`; import app code with `#lib/...` (not `$lib`). Resolve links with `resolve()` from `$app/paths`.
- Static SPA (`ssr = false`); `build/404.html` is a copy of the shell for GitHub Pages.
- The service worker (`src/service-worker/`) precaches the build so the app opens offline.
