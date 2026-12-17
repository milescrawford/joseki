import { expect, test, type Page } from "@playwright/test";
import { deployed } from "./helpers";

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
    if (r.status() === 200) expect((await r.json()).version).toBe(3);
  });

  test("saves a joseki to the account, then deletes it", async ({ page }) => {
    await signIn(page);
    const name = `E2E check ${Date.now()}`;
    await page.goto("/edit/");
    await page.locator("svg.board").first().waitFor();
    const box = (await page.locator("svg.board").first().boundingBox())!;
    await page.mouse.click(box.x + ((15 + 0.8) / 19.6) * box.width, box.y + ((3 + 0.8) / 19.6) * box.height);
    await page.locator("textarea").fill(name);
    const [saved] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/joseki") && r.request().method() === "PUT"),
      page.getByRole("button", { name: "Save Joseki" }).click(),
    ]);
    expect(saved.status()).toBe(200);
    await expect(page.getByRole("button", { name: new RegExp(name) })).toBeVisible();

    // Prove it came from the server: drop the browser copy and reload.
    await page.evaluate(() => localStorage.removeItem("josekis"));
    await page.reload();
    await expect(page.getByRole("button", { name: new RegExp(name) })).toBeVisible({ timeout: 10_000 });

    page.on("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: new RegExp(name) }).click();
    const [deleted] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/joseki") && r.request().method() === "PUT"),
      page.getByRole("button", { name: "Delete This Joseki" }).click(),
    ]);
    expect(deleted.status()).toBe(200);
    await expect(page.getByRole("button", { name: new RegExp(name) })).toHaveCount(0);
    await page.evaluate(() => localStorage.removeItem("josekis"));
    await page.reload();
    await page.locator(".joseki-card").first().waitFor();
    await expect(page.getByRole("button", { name: new RegExp(name) })).toHaveCount(0);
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
