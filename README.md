# Langapp

A personal Spanish flashcard PWA (SvelteKit, static, no server). Live at https://julekb.github.io/langapp/.
Plans: [docs/plan-v2.md](docs/plan-v2.md) and [docs/mvp-task-plan.md](docs/mvp-task-plan.md).

## Run locally

Needs Node 22+.

```sh
npm install
npm run dev        # http://localhost:5173
```

## Scripts

| Script              | What it does                                                                           |
| ------------------- | -------------------------------------------------------------------------------------- |
| `npm run check`     | Type check (svelte-check)                                                              |
| `npm run lint`      | Prettier and ESLint                                                                    |
| `npm run test:unit` | Vitest                                                                                 |
| `npm run test:e2e`  | Playwright (builds, then serves on :4173). Run `npx playwright install chromium` once. |
| `npm test`          | Unit tests, then e2e                                                                   |
| `npm run build`     | Static build into `build/` (with `404.html` copy for Pages)                            |

To test a production build under the Pages path: `BASE_PATH=/langapp npm run build && npm run preview`, then open `http://localhost:4173/langapp/`. The e2e tests expect the build without a base path.

## Environment variables

| Name                      | Where                                 | Purpose                                   |
| ------------------------- | ------------------------------------- | ----------------------------------------- |
| `BASE_PATH`               | CI sets `/langapp`; empty locally     | Base path of the site (`paths.base`)      |
| `PUBLIC_GOOGLE_CLIENT_ID` | GitHub Actions variable, local `.env` | Google OAuth client ID (used from T10 on) |
| `CHROMIUM_PATH`           | optional                              | Use an existing Chromium for Playwright   |

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml`: lint, check, unit tests, build, e2e, then deploy to GitHub Pages.
One-time setup: in the repo, Settings, Pages, set Source to **GitHub Actions**.

## Layout

- `src/routes/` pages: Today, Cards, Write, Talk
- `src/lib/components/` shared UI (bottom tab bar)
- `src/service-worker.ts` precaches the build so the app opens offline
- `static/manifest.webmanifest`, `static/icons/` PWA files (`node scripts/make-icons.mjs` regenerates icons)
