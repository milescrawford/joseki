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
    await expect.poll(async () => Number((await score.innerText()).replace(/,/g, ""))).toBeGreaterThan(0);
    // The library's only joseki is done, so all of it is covered today.
    const covered = page.getByRole("row", { name: /^Joseki Covered Today:/ }).getByRole("cell");
    await expect.poll(async () => (await covered.innerText()).trim()).toBe("100 %");
    // Today's correct answers are counted per joseki, so practice leans away from it.
    const correct = await page.evaluate(() => JSON.parse(localStorage.getItem("correctToday") ?? "null"));
    expect(Object.values(correct.counts)).toEqual([1]);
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

  test("marks the last move of a start point's position", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    // Practice only from "Existing Josekis", the position after the test joseki's first move.
    await page.locator("label", { hasText: "Empty board" }).click();
    await page.reload();
    await expect(page.getByLabel("Empty board")).not.toBeChecked();
    const stones = page.locator("svg.board circle[r='0.47']");
    const marker = page.locator("svg.board circle[r='0.22']");
    await expect(stones.first()).toBeVisible();
    await expect(marker).toHaveCount(1);
    // The marker sits on a stone.
    const [mx, my] = [await marker.getAttribute("cx"), await marker.getAttribute("cy")];
    await expect(page.locator(`svg.board circle[r='0.47'][cx='${mx}'][cy='${my}']`)).toHaveCount(1);
  });

  test("flags a move that starts no joseki", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    await clickPoint(page, 9, 9);
    await expect(page.getByText("No Joseki Start Here!")).toBeVisible();
    await expect(page.getByRole("link", { name: "Add this variation as a new joseki" })).toHaveAttribute("href", /\/edit\/\?position=0&play=9%2C9/);
  });

  test("accepts a joseki in any corner and orientation", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    // The test joseki starts on the top-right 4-4 point (15,3); its image in the top-left corner is just as right.
    await clickPoint(page, 3, 3);
    // White answers with an image of its reply (13,2) in that corner: 5,2 or its mirror 2,5.
    await expect(page.locator("svg.board circle[r='0.47']:is([cx='5'][cy='2'], [cx='2'][cy='5'])")).toHaveCount(1, { timeout: 5000 });
    await expect(page.getByText("No Joseki Start Here!")).toHaveCount(0);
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
  test("shows start points and complete joseki as thumbnail cards, and jumps to one", async ({ page }) => {
    await setup(page);
    await page.goto("/edit/");
    const starts = page.locator("section[aria-label='Starting Points'] button");
    const ends = page.locator("section[aria-label='Complete Joseki'] button");
    await expect(starts.first()).toContainText("Empty board");
    await expect(ends).toHaveCount(1);
    await expect(ends.first().locator("svg.board circle[r='0.47']")).toHaveCount(3);
    await ends.first().click();
    await expect(page.locator(".board-bg svg.board circle[r='0.47']")).toHaveCount(3);
    await expect(ends.first()).toHaveAttribute("aria-current", "true");
  });

  test("lists named points, and saves a new end point that survives a reload", async ({ page }) => {
    await setup(page);
    await page.goto("/edit/");
    await expect(page.locator("section[aria-label='Complete Joseki'] button", { hasText: "Test joseki" })).toBeVisible();
    await clickPoint(page, 9, 9);
    await clickPoint(page, 10, 10);
    await expect(page.getByText("Black to play.")).toBeVisible();
    await page.locator("label", { hasText: "End point" }).click();
    await page.locator("#position-name").fill("E2E new joseki");
    await page.locator("#position-name").press("Enter");
    await page.reload();
    await page.locator("section[aria-label='Complete Joseki'] button", { hasText: "E2E new joseki" }).click();
    await expect(page.locator(".board-bg svg.board circle[cx='10'][cy='10'][r='0.47']")).toHaveCount(1);
    await expect(page.getByLabel("End point")).toBeChecked();
  });

  test("shows the next moves in the library and follows them", async ({ page }) => {
    await setup(page);
    await page.goto("/edit/");
    // The test joseki is stored turned into the top-right corner: 15,3 13,2 16,5.
    await expect(page.locator(".board-bg svg.board circle[cx='15'][cy='3'][r='0.45']")).toHaveCount(1);
    await clickPoint(page, 15, 3);
    await expect(page.locator(".board-bg svg.board circle[cx='13'][cy='2'][r='0.45']")).toHaveCount(1);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.locator(".board-bg svg.board circle[r='0.47']")).toHaveCount(0);
  });

  test("Back steps one move up the line on the board, after jumping and after edits", async ({ page }) => {
    await setup(page);
    await page.goto("/edit/");
    const stones = page.locator(".board-bg svg.board circle[r='0.47']");
    // The test joseki ends after 15,3 13,2 16,5.
    await page.locator("section[aria-label='Complete Joseki'] button", { hasText: "Test joseki" }).click();
    await expect(stones).toHaveCount(3);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(stones).toHaveCount(2);
    await clickPoint(page, 9, 9); // a new move
    await expect(stones).toHaveCount(3);
    await page.locator("label", { hasText: "End point" }).click();
    await expect(page.getByLabel("End point")).toBeChecked();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(stones).toHaveCount(2);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(stones).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Back", exact: true })).toBeDisabled();
    await page.locator("section[aria-label='Complete Joseki'] button", { hasText: "Test joseki" }).click();
    await page.getByRole("button", { name: "Back to Empty" }).click();
    await expect(stones).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Back to Empty" })).toBeDisabled();
  });

  test("opens a position from a practice link, with the move played", async ({ page }) => {
    await setup(page);
    await page.goto("/edit/?position=0&play=9%2C9");
    await expect(page.locator(".board-bg svg.board circle[cx='9'][cy='9'][r='0.47']")).toHaveCount(1);
    await expect(page.getByText("White to play.")).toBeVisible();
  });
});

test("help page", async ({ page }) => {
  await setup(page);
  await page.goto("/about/");
  await expect(page.getByText("Practice Screen")).toBeVisible();
  await expect(page.getByText("Edit Screen")).toBeVisible();
});
