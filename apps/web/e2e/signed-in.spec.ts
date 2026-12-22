import { expect, test, type Page } from "@playwright/test";
import { clickPoint, deployed } from "./helpers";

/*
 * Signed-in checks against a deployed stack, using a dedicated test account.
 * Needs BASE_URL, E2E_EMAIL and E2E_PASSWORD (never commit the password; in CI it is a secret).
 * They only add and then remove their own joseki, and post a tiny score for today.
 */
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

test.describe.configure({ mode: "serial" });
test.describe("signed in", () => {
  test.skip(!deployed || !email || !password, "needs BASE_URL, E2E_EMAIL and E2E_PASSWORD");

  async function signIn(page: Page) {
    await page.addInitScript(() => localStorage.setItem("welcomeSeen", "seen"));
    await page.goto("/");
    await page.getByText("Login", { exact: true }).click();
    await page.waitForURL(/login\.joseki\.cat/);
    await page.locator('input[name="username"]:visible').first().fill(email!);
    const pw = page.locator('input[name="password"]:visible').first();
    if (!(await pw.isVisible().catch(() => false))) {
      // Newer Cognito sign-in pages ask for the username first.
      await page.locator('button[type="submit"]:visible, input[type="submit"]:visible').first().click();
    }
    await pw.fill(password!);
    await page.locator('input[name="signInSubmitButton"]:visible, button[type="submit"]:visible').first().click();
    await page.waitForURL((u) => !u.hostname.startsWith("login.") && !u.pathname.startsWith("/login"), { timeout: 20_000 });
    await expect(page.locator("nav")).toContainText(email!.split("@")[0]!);
  }

  const token = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("auth")!).idToken as string);

  test("signs in and loads joseki from the server", async ({ page }) => {
    await signIn(page);
    const r = await page.request.get("/api/joseki", { headers: { authorization: `Bearer ${await token(page)}` } });
    expect([200, 404]).toContain(r.status());
    if (r.status() === 200) {
      const body = await r.json();
      expect(body.data.version).toBe(4);
      expect(typeof body.rev).toBe("number");
    }
  });

  test("saves a joseki to the account, then deletes it", async ({ page }) => {
    await signIn(page);
    const name = `E2E check ${Date.now()}`;
    // The save that sends (or no longer sends) the test name: earlier saves may still be finishing.
    const saved = (withName: boolean) => page.waitForResponse((r) =>
      r.url().endsWith("/api/joseki") && r.request().method() === "PUT" && (r.request().postData() ?? "").includes(name) === withName);
    const click = (x: number, y: number) => clickPoint(page, x, y);
    await page.goto("/edit/");
    await page.locator("svg.board").first().waitFor();
    // Two moves in the middle of the board, a line no real joseki uses; then make it a named end point.
    await click(9, 9);
    await click(10, 10);
    await expect(page.getByText("Black to play.")).toBeVisible();
    // A run that failed part-way may have left this line behind, already an end point.
    if (!(await page.getByLabel("End point").isChecked())) await page.locator("label", { hasText: "End point" }).click();
    await expect(page.getByLabel("End point")).toBeChecked();
    await page.locator("#position-name").fill(name);
    const [r] = await Promise.all([saved(true), page.locator("#position-name").press("Enter")]);
    expect(r.status()).toBe(200);

    // Prove it came from the server: drop the browser copy and reload.
    await page.evaluate(() => localStorage.removeItem("josekis"));
    await page.reload();
    await expect(page.locator("section[aria-label='Complete Joseki'] button", { hasText: name })).toBeVisible({ timeout: 10_000 });

    // Delete the first of the two moves, which removes both positions.
    page.on("dialog", (d) => void d.accept());
    const toEmpty = page.getByRole("button", { name: "Back to Empty" });
    if (await toEmpty.isEnabled()) await toEmpty.click();
    await click(9, 9);
    await expect(page.getByRole("button", { name: "Delete Branch" })).toBeEnabled();
    const [deleted] = await Promise.all([saved(false), page.getByRole("button", { name: "Delete Branch" }).click()]);
    expect(deleted.status()).toBe(200);
    await page.evaluate(() => localStorage.removeItem("josekis"));
    await page.reload();
    await page.locator("section[aria-label='Starting Points'] button").first().waitFor();
    await expect(page.locator("section[aria-label='Complete Joseki'] button", { hasText: name })).toHaveCount(0);
  });

  test("records scores and streaks", async ({ page }) => {
    await signIn(page);
    const auth = { authorization: `Bearer ${await token(page)}` };
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const before = await page.request.get(`/api/scores?date=${today}`, { headers: auth });
    const prev = before.status() === 200 ? await before.json() : { highScore: 0 };
    const post = await page.request.post("/api/scores", { headers: auth, data: { date: today, score: 1, highScore: prev.highScore } });
    expect(post.status()).toBe(200);
    const after = await (await page.request.get(`/api/scores?date=${today}`, { headers: auth })).json();
    expect(after.streak).toBeGreaterThanOrEqual(1);
    expect(after.highScore).toBe(prev.highScore);
  });
});
