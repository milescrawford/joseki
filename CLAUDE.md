# Joseki Cat

A go (baduk) joseki practice app, https://joseki.cat. This is the rebuild on the `rebuild` branch; the old app still lives in `site/` and `api/` until the switch-over. Spec: https://claude.ai/artifact/SMZrGwf18exYMWxcU2FDBP

## Layout
- `packages/core` — all game logic as pure, tested TypeScript: moves, symmetries, Go rules, the practice tree and engine, scoring and streaks, editor rules, the saved-data schema and its upgrades. No browser or AWS code here.
- `apps/web` — React + Vite frontend. So far: the practice page, SVG board (`src/board/Board.tsx`), and browser storage using the old app's localStorage keys (`src/storage.ts`).
- `apps/api` — Node.js Lambda API (not built yet).
- `infra` — AWS CDK (not built yet).

## Commands
- `pnpm install`
- `pnpm dev` — run the web app at http://localhost:5173
- `pnpm test` — all tests; `pnpm --filter @joseki/core test` for one package
- `pnpm typecheck`

## Rules for changes
- Put logic in `packages/core` with tests first; UI and API code should stay thin.
- Saved data format: defined once in `packages/core/src/schema.ts`. Never change it in place. Bump `CURRENT_VERSION`, add a step in `upgrade.ts`, and add a test with data in the old format. Real users' data in every past format must keep loading (`test/legacy-fixtures.json`).
- Coordinates: `x` is the column from the left, `y` the row from the top, 0-18.
- The player is always black in practice; the app answers as white.
- Keep the scoring formula and streak rules unchanged unless asked; users compare scores over time.
