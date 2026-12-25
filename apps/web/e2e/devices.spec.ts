import { expect, test, type Browser, type Page } from "@playwright/test";
import { clickPoint, deployed, LEGACY_DATA } from "./helpers";

/*
 * One account used on two devices in turn (two browsers), against a small fake of the API. Each device
 * picks up what the other saved when the person comes back to it. The API's own rules for merging
 * saves are tested in apps/api; this fake only keeps the latest of each.
 */
test.skip(deployed, "uses a fake server; runs against the local build only");

const server = {
  joseki: null as { data: unknown; rev: number } | null,
  scores: null as { highScore: number; today?: { date: string } } | null,
};

function api(method: string, path: string, body: Record<string, unknown> | null): { status: number; body: unknown } {
  const route = `${method} ${path.replace(/^\/api/, "")}`;
  if (route === "GET /joseki") return server.joseki ? { status: 200, body: server.joseki } : { status: 404, body: {} };
  if (route === "PUT /joseki") {
    if (body!.baseRev !== (server.joseki?.rev ?? 0)) return { status: 409, body: { rev: server.joseki?.rev ?? 0 } };
    server.joseki = { data: body!.data, rev: (server.joseki?.rev ?? 0) + 1 };
    return { status: 200, body: { rev: server.joseki.rev } };
  }
  if (route === "GET /scores") return server.scores ? { status: 200, body: { ...server.scores, streak: 1 } } : { status: 404, body: {} };
  if (route === "POST /scores") {
    server.scores = { highScore: Math.max(server.scores?.highScore ?? 0, body!.highScore as number), today: body!.today as { date: string } };
    return { status: 200, body: { stored: true } };
  }
  return { status: 404, body: {} };
}

/** A signed-in browser whose /api calls go to the in-memory API. */
async function device(browser: Browser, opts: { data?: unknown } = {}): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript(({ data }) => {
    if (sessionStorage.getItem("e2e-init")) return;
    sessionStorage.setItem("e2e-init", "1");
    localStorage.clear();
    localStorage.setItem("welcomeSeen", "seen");
    localStorage.setItem("auth", JSON.stringify({ idToken: "fake", expiresAt: Date.now() + 86_400_000, email: "e2e@example.com", sub: "user-1" }));
    if (data) localStorage.setItem("josekis", JSON.stringify(data));
  }, { data: opts.data ?? null });
  await context.addInitScript(() => (Math.random = () => 0));
  await context.route("**/api/**", async (route) => {
    const req = route.request();
    const r = api(req.method(), new URL(req.url()).pathname, req.postDataJSON());
    await route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
  });
  const page = await context.newPage();
  page.on("dialog", (d) => {
    throw new Error(`Unexpected dialog: ${d.message()}`);
  });
  return page;
}

/** What the page does when the person switches back to its tab or window. */
const comeBack = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

const stat = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(`^${name}:`) }).getByRole("cell");
const statValue = async (page: Page, name: string) => Number((await stat(page, name).innerText()).replace(/[,%\s]/g, ""));
/** Today's score as saved on the device (the one shown counts up to it). */
const savedScore = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem("dayScore") ?? "{}").score as number | undefined) ?? 0);

/** Play the test joseki (15,3 13,2 16,5 in practice) to its end. */
async function playJoseki(page: Page) {
  await expect(page.locator("svg.board")).toBeVisible();
  const saved = page.waitForResponse((r) => r.url().includes("/api/scores") && r.request().method() === "POST");
  await clickPoint(page, 15, 3);
  await expect(page.locator("svg.board circle[cx='13'][cy='2'][r='0.47']")).toHaveCount(1, { timeout: 5000 });
  await page.waitForTimeout(300); // clicks are ignored while the reply animates
  await clickPoint(page, 16, 5);
  await expect(page.getByText("Hooray!")).toBeVisible();
  await saved;
}

test.describe.configure({ mode: "serial" });

test("today's score and joseki carry over between devices", async ({ browser }) => {
  Object.assign(server, { joseki: null, scores: null });
  // Phone: the first sign-in uploads the joseki kept in its browser; practice one.
  const phone = await device(browser, { data: LEGACY_DATA });
  await phone.goto("/");
  await playJoseki(phone);
  await expect.poll(() => savedScore(phone)).toBeGreaterThan(0);
  const morning = await savedScore(phone);

  // Laptop, later: carries on from the phone's score, streak and combo.
  const laptop = await device(browser);
  await laptop.goto("/");
  await expect.poll(() => statValue(laptop, "Score")).toBe(morning);
  await expect.poll(() => statValue(laptop, "Combo")).toBe(1);
  await expect.poll(() => statValue(laptop, "Daily Streak")).toBe(1);
  await expect.poll(() => statValue(laptop, "Joseki Covered Today")).toBe(100);
  await playJoseki(laptop);
  await expect.poll(() => savedScore(laptop)).toBeGreaterThan(morning);
  const afternoon = await savedScore(laptop);
  await expect.poll(() => statValue(laptop, "Combo")).toBe(2);

  // Back to the phone, still open on the practice page: it shows the laptop's total.
  await comeBack(phone);
  await expect.poll(() => statValue(phone, "Score")).toBe(afternoon);
  await expect.poll(() => statValue(phone, "Combo")).toBe(2);

  // A joseki added on the laptop shows up on the phone's open editor, which then saves without a conflict.
  await laptop.goto("/edit/");
  await expect(laptop.getByText("The empty board. 1 next move.")).toBeVisible();
  await phone.goto("/edit/");
  await expect(phone.getByText("The empty board. 1 next move.")).toBeVisible();
  const laptopSaved = laptop.waitForResponse((r) => r.url().endsWith("/api/joseki") && r.request().method() === "PUT");
  await clickPoint(laptop, 9, 9);
  await expect((await laptopSaved).status()).toBe(200);
  await comeBack(phone);
  await expect(phone.getByText("The empty board. 2 next moves.")).toBeVisible();
  const phoneSaved = phone.waitForResponse((r) => r.url().endsWith("/api/joseki") && r.request().method() === "PUT");
  await clickPoint(phone, 10, 10);
  await expect((await phoneSaved).status()).toBe(200);
});
