# Joseki Cat

A go (baduk) joseki practice app, https://joseki.cat. This is the rebuild on the `rebuild` branch; the old app still lives in `site/` and `api/` until the switch-over. Spec: https://claude.ai/artifact/SMZrGwf18exYMWxcU2FDBP

## Layout
- `packages/core` — all game logic as pure, tested TypeScript: moves, symmetries, Go rules, the practice tree and engine, scoring and streaks, editor rules, the saved-data schema and its upgrades. No browser or AWS code here.
- `apps/web` — React + Vite frontend: pages in `src/practice`, `src/edit`, `src/help`; SVG board in `src/board/Board.tsx`; `src/data.ts` decides local vs. server storage (signed in = server is the source of truth, first sign-in uploads local joseki); `src/storage.ts` uses the old app's localStorage keys; `src/analytics.ts` is Google Analytics (prod only, same events as before).
- `apps/api` — Node.js Lambda API: `src/app.ts` (routes), `src/store.ts` (DynamoDB, one item per user per kind, keyed by Cognito `sub`). Routes live under `/api/` on the site.
- `infra` — AWS CDK stack (`lib/joseki-stack.ts`, per-stage settings in `lib/config.ts`): CloudFront serving the web app from S3 and `/api/*` to API Gateway (Cognito JWT authorizer) -> Lambda -> DynamoDB. Reuses the existing Cognito pool `us-east-1_EveEoZbAP` with a new public PKCE app client.
- `tools/migrate` — one-off copy of users' data from the old S3 bucket (`joseki`, keys `<email>/joseki.json` and `<email>/scores.json`) into the new DynamoDB table, matching emails to Cognito ids. Dry run unless `--write`; never overwrites existing new data unless `--overwrite`. Safe to re-run (refreshes stale copies, keeps new-site saves, reports conflicts). Its report contains emails and is gitignored. Cutover steps: `docs/CUTOVER.md`.

## Sign-in
`apps/web/src/auth.ts`: Cognito hosted UI (login.joseki.cat), code flow with PKCE, tokens in localStorage, refreshed automatically. The site reads `/config.json` (written by the CDK deploy) for the Cognito client id; local dev can set `VITE_COGNITO_DOMAIN` and `VITE_COGNITO_CLIENT_ID`.

## CI and deploying
`.github/workflows/rebuild.yml`: every PR and push runs type checks, unit tests and browser tests. Pushes to `rebuild` then deploy staging through the `joseki-github-deploy` role (GitHub OIDC, stack `JosekiCat-github` in `infra/lib/github-stack.ts`) and run the browser tests against staging, signed in with the test account from the `E2E_EMAIL`/`E2E_PASSWORD` secrets. Production is deployed only by hand: `gh workflow run Rebuild --ref rebuild` promotes the commit staging last deployed successfully (`-f sha=<commit>` for another) to stack `JosekiCat-prod`, then runs the browser tests against it. Until cutover, prod is served at its CloudFront URL only, not joseki.cat. The old site's deploy (`main.yml`, on `master`) is untouched until cutover.

Never deploy without the owner's go-ahead. `pnpm --filter @joseki/web build`, then `cd infra && npx cdk deploy -c stage=staging` (or `prod`). `npx cdk synth` and `pnpm --filter @joseki/infra test` need no AWS access.

## Commands
- `pnpm install`
- `pnpm dev` — run the web app at http://localhost:5173 with instant reload. It uses staging's sign-in and API (staging's Cognito client allows the localhost callback), so you can sign in and see real staging data; `JOSEKI_BACKEND=none pnpm dev` for browser storage only. Use this to iterate on UI changes before pushing (a push deploys staging).
- `pnpm --filter @joseki/web e2e` — browser tests (Playwright) against the built app; with `BASE_URL=<site>` they also check a deployed stack, and with `E2E_EMAIL`/`E2E_PASSWORD` (test account, never committed) the signed-in flows
- `pnpm test` — all tests; `pnpm --filter @joseki/core test` for one package
- `pnpm typecheck`

## Rules for changes
- Put logic in `packages/core` with tests first; UI and API code should stay thin.
- Saved data format: defined once in `packages/core/src/schema.ts`. Never change it in place. Bump `CURRENT_VERSION`, add a step in `upgrade.ts`, and add a test with data in the old format. Real users' data in every past format must keep loading (`test/legacy-fixtures.json`).
- Coordinates: `x` is the column from the left, `y` the row from the top, 0-18.
- The player is always black in practice; the app answers as white.
- Keep the scoring formula and streak rules unchanged unless asked; users compare scores over time.

## UI and in-browser changes: use the local dev loop
Do every visual, layout or other in-browser change in the local dev loop first, never by pushing to see it on staging (a staging deploy is slow).
- Make sure `pnpm dev` is running from the repo root (http://localhost:5173; check with `lsof -iTCP:5173 -sTCP:LISTEN`, start it in the background if not). It uses staging's sign-in and API, so signed-in flows work locally.
- Edit the files in the working tree; Vite reloads them in the owner's open browser at once. Look at the result yourself too (browser pane or a Playwright screenshot) before reporting.
- Iterate there until the owner is happy. Don't commit or push until they say so; a push to `rebuild` deploys staging.
- Before committing, run `pnpm typecheck`, `pnpm test` and `pnpm --filter @joseki/web e2e`.
- The old site (`site/`, Bootswatch "Sketchy" theme in `apps/web/public/bootstrap.min.css`) is the visual reference; keep new UI in the same style using the theme's Bootstrap classes.
