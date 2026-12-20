import { expect, test } from "@playwright/test";
import { clickPoint, setup } from "./helpers";

test.describe("practice", () => {
  test("shows the welcome dialog once", async ({ page }) => {
    await setup(page, { welcomeSeen: false });
    await page.goto("/");
    await expect(page.getByText("Welcome to Joseki Cat")).toBeVisible();
    await page.getByRole("button", { name: "Let's Go!" }).click();
    await page.reload();
    await expect(page.locator("svg.board")).toBeVisible();
    await expect(page.getByText("Welcome to Joseki Cat")).toHaveCount(0);
  });

  test("plays a joseki to the end and scores it", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    await expect(page.locator("svg.board")).toBeVisible();
    // Practice stores joseki turned into the top-right corner: 3,3 2,5 5,2 becomes 15,3 13,2 16,5.
    await clickPoint(page, 15, 3);
    await expect(page.locator("svg.board circle[cx='13'][cy='2'][r='0.47']")).toHaveCount(1, { timeout: 5000 }); // white answers
    await page.waitForTimeout(300); // clicks are ignored while the reply animates
    await clickPoint(page, 16, 5);
    await expect(page.getByText("Hooray!")).toBeVisible();
    await expect(page.getByText('Your comment: "Test joseki"')).toBeVisible();
    // The score counts up, so wait for it.
    const score = page.getByRole("row", { name: /^Score:/ }).getByRole("cell");
    await expect.poll(async () => Number(await score.innerText())).toBeGreaterThan(0);
  });

  test("lists the start points to practice from", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    // The test joseki's group name becomes a start point on its first move.
    await expect(page.locator(".form-check-label")).toHaveText(["Empty board", "Existing Josekis"]);
    // The theme hides the real checkbox and draws its own on the label, which is what people click.
    await page.locator("label", { hasText: "Existing Josekis" }).click();
    await expect(page.getByLabel("Existing Josekis")).not.toBeChecked();
    await page.reload();
    await expect(page.getByLabel("Existing Josekis")).not.toBeChecked();
    await expect(page.getByLabel("Empty board")).toBeDisabled(); // the last one selected can't be unticked
  });

  test("flags a move that starts no joseki", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    await clickPoint(page, 9, 9);
    await expect(page.getByText("No Joseki Start Here!")).toBeVisible();
    await expect(page.getByRole("link", { name: "Add this variation as a new joseki" })).toHaveAttribute("href", /\/edit\/\?moves=/);
  });

  test("marks a wrong reply", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    await clickPoint(page, 15, 3);
    await expect(page.locator("svg.board circle[cx='13'][cy='2'][r='0.47']")).toHaveCount(1, { timeout: 5000 });
    await page.waitForTimeout(300);
    await clickPoint(page, 10, 10);
    await expect(page.getByText("Not a correct move.")).toBeVisible();
  });
});

test.describe("edit", () => {
  test("lists saved joseki, and saves a new one that survives a reload", async ({ page }) => {
    await setup(page);
    await page.goto("/edit/");
    await expect(page.locator(".group-header", { hasText: "Existing Josekis" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Test joseki/ })).toBeVisible();
    await clickPoint(page, 15, 3);
    await clickPoint(page, 13, 2);
    await expect(page.locator("svg.board text", { hasText: "2" }).first()).toBeVisible();
    await page.locator("textarea").fill("E2E new joseki");
    await page.getByRole("button", { name: "Save Joseki" }).click();
    await expect(page.getByRole("button", { name: /E2E new joseki/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: /E2E new joseki/ })).toBeVisible();
  });

  test("opens moves from a practice link", async ({ page }) => {
    await setup(page);
    await page.goto(`/edit/?moves=${encodeURIComponent(JSON.stringify(["3,3,false", "2,5,false"]))}`);
    await expect(page.locator("svg.board").first().locator("text", { hasText: "2" })).toHaveCount(1);
  });
});

test("help page", async ({ page }) => {
  await setup(page);
  await page.goto("/about/");
  await expect(page.getByText("Practice Screen")).toBeVisible();
  await expect(page.getByText("Edit Screen")).toBeVisible();
});
