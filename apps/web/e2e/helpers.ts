import type { Page } from "@playwright/test";

export const deployed = Boolean(process.env.BASE_URL);

/** One joseki in the old app's v2 format, so tests also cover reading old browser data. */
export const LEGACY_DATA = {
  version: 2,
  userSettings: { allowUnrestrictedAutoStones: false },
  groups: [{ name: "Existing Josekis", enabled: true, josekis: [{ id: 1, comment: "Test joseki", enabled: true, moves: ["3,3,false", "2,5,false", "5,2,false"] }] }],
};

/** Fresh browser state with the legacy data, the welcome dialog seen, and Math.random fixed at 0 (black starts, first options chosen). */
export async function setup(page: Page, opts: { welcomeSeen?: boolean; data?: unknown } = {}) {
  await page.addInitScript(
    ({ data, welcomeSeen }) => {
      if (sessionStorage.getItem("e2e-init")) return;
      sessionStorage.setItem("e2e-init", "1");
      localStorage.clear();
      if (data) localStorage.setItem("josekis", JSON.stringify(data));
      if (welcomeSeen) localStorage.setItem("welcomeSeen", "seen");
    },
    { data: opts.data === undefined ? LEGACY_DATA : opts.data, welcomeSeen: opts.welcomeSeen ?? true },
  );
  await page.addInitScript(() => (Math.random = () => 0));
}

/** Click the intersection (x = column from left, y = row from top) on the first full board. */
export async function clickPoint(page: Page, x: number, y: number) {
  const board = page.locator("svg.board").first();
  await board.scrollIntoViewIfNeeded();
  // Wait for the board to stop moving (the page may still be scrolling back to it).
  let box = (await board.boundingBox())!;
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(50);
    const next = (await board.boundingBox())!;
    if (next.x === box.x && next.y === box.y) break;
    box = next;
  }
  // Full board viewBox: -0.8 .. 18.8 (19.6 units) on both axes.
  await page.mouse.click(box.x + ((x + 0.8) / 19.6) * box.width, box.y + ((y + 0.8) / 19.6) * box.height);
}
