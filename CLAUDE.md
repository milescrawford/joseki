# Joseki Cat

A go (baduk) joseki practice app, https://joseki.cat. It replaced the original app (removed from the tree; see git history before the cutover) in December 2026. Spec: https://claude.ai/artifact/SMZrGwf18exYMWxcU2FDBP

## Layout
- `packages/core` — all game logic as pure, tested TypeScript: moves, symmetries, Go rules, the practice tree and engine, scoring and streaks, editor rules, the saved-data schema and its upgrades. No browser or AWS code here.
- `apps/web` — React + Vite frontend: pages in `src/practice`, `src/edit`, `src/help`; SVG board in `src/board/Board.tsx`; `src/data.ts` decides local vs. server storage (signed in = server is the source of truth, first sign-in uploads local joseki); `src/storage.ts` uses the old app's localStorage keys; `src/analytics.ts` is Google Analytics (prod only, same events as before).
- `apps/api` — Node.js Lambda API: `src/app.ts` (routes), `src/store.ts` (DynamoDB, one item per user per kind, keyed by Cognito `sub`). Routes live under `/api/` on the site.
- `infra` — AWS CDK stack (`lib/joseki-stack.ts`, per-stage settings in `lib/config.ts`): CloudFront serving the web app from S3 and `/api/*` to API Gateway (Cognito JWT authorizer) -> Lambda -> DynamoDB. Reuses the existing Cognito pool `us-east-1_EveEoZbAP` with a new public PKCE app client.
- `tools/migrate` — one-off copy of users' data from the old S3 bucket (`joseki`, keys `<email>/joseki.json` and `<email>/scores.json`) into the new DynamoDB table, matching emails to Cognito ids. Dry run unless `--write`; never overwrites existing new data unless `--overwrite`. Safe to re-run (refreshes stale copies, keeps new-site saves, reports conflicts). Its report contains emails and is gitignored. The cutover is done; `docs/CUTOVER.md` records how it went. The old bucket is kept as a read-only backup.

## Sign-in
`apps/web/src/auth.ts`: Cognito hosted UI (login.joseki.cat), code flow with PKCE, tokens in localStorage, refreshed automatically. The site reads `/config.json` (written by the CDK deploy) for the Cognito client id; local dev can set `VITE_COGNITO_DOMAIN` and `VITE_COGNITO_CLIENT_ID`.

## CI and deploying
`.github/workflows/deploy.yml`: every pull request and every push to `master` runs type checks, unit tests and browser tests. A push to `master` then deploys staging (staging.joseki.cat, stack `JosekiCat-staging`) through the `joseki-github-deploy` role (GitHub OIDC, stack `JosekiCat-github` in `infra/lib/github-stack.ts`) and runs the browser tests against it, signed in with the test account from the `E2E_EMAIL`/`E2E_PASSWORD` secrets. If staging passes, the same commit is deployed to production (joseki.cat, stack `JosekiCat-prod`) and tested there. **A push to `master` goes to production**, so push only with the owner's go-ahead. To redeploy production at an earlier commit (roll back): `gh workflow run Deploy -f sha=<commit>`.

Never deploy without the owner's go-ahead. By hand: `pnpm --filter @joseki/web build`, then `cd infra && npx cdk deploy -c stage=staging` (or `prod`). `npx cdk synth` and `pnpm --filter @joseki/infra test` need no AWS access.

## Commands
- `pnpm install`
- `pnpm dev` — run the web app at http://localhost:5173 with instant reload. It uses staging's sign-in and API (staging's Cognito client allows the localhost callback), so you can sign in and see real staging data; `JOSEKI_BACKEND=none pnpm dev` for browser storage only. Use this to iterate on UI changes before pushing (a push to `master` deploys staging, then production).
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
- Iterate there until the owner is happy. Don't commit or push until they say so; a push to `master` deploys staging, then production.
- Before committing, run `pnpm typecheck`, `pnpm test` and `pnpm --filter @joseki/web e2e`.
- Keep new UI in the style of the original app: the Bootswatch "Sketchy" theme in `apps/web/public/bootstrap.min.css`, using the theme's Bootstrap classes.
