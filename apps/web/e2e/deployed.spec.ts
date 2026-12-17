import { expect, test } from "@playwright/test";
import { deployed, setup } from "./helpers";

/** Checks that only make sense against a deployed stack (CloudFront + API + Cognito). */
test.describe("deployed site", () => {
  test.skip(!deployed, "set BASE_URL to run against a deployed site");

  test("serves its settings", async ({ request }) => {
    const r = await request.get("/config.json");
    expect(r.ok()).toBe(true);
    const c = await r.json();
    expect(c.cognitoDomain).toBe("login.joseki.cat");
    expect(c.cognitoClientId).toMatch(/^[a-z0-9]+$/);
  });

  test("API refuses requests without a token, in JSON", async ({ request }) => {
    for (const path of ["/api/joseki", "/api/scores?date=2026-01-01"]) {
      const r = await request.get(path);
      expect(r.status(), path).toBe(401);
      expect(r.headers()["content-type"], path).toContain("json");
    }
  });

  test("API errors are never rewritten into the web page", async ({ request }) => {
    const r = await request.get("/api/does-not-exist");
    expect(r.headers()["content-type"]).not.toContain("text/html");
  });

  test("page paths load the app", async ({ request }) => {
    for (const path of ["/", "/edit/", "/about/", "/login/"]) {
      const r = await request.get(path);
      expect(r.status(), path).toBe(200);
      expect(await r.text(), path).toContain('<div id="root">');
    }
  });

  test("login sends people to the Cognito sign-in page with PKCE", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    const site = page.url();
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().startsWith("https://login.joseki.cat/oauth2/authorize")),
      page.getByText("Login", { exact: true }).click(),
    ]);
    const u = new URL(req.url());
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("redirect_uri")).toBe(new URL("/login/", site).toString());
  });
});
