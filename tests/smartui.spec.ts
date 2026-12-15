import test from "../lambdatest-setup";
import { expect } from "@playwright/test";

// Every test is snapshotted automatically at its end (see lambdatest-setup.ts).
// Use smartuiCapture(page, name) for extra snapshots in the middle of a test.
test.describe("SmartUI visual snapshots", () => {
  test("todomvc empty state", async ({ page }) => {
    await page.goto("https://demo.playwright.dev/todomvc");
    // The UI is rendered by JavaScript: wait for it before the snapshot.
    await expect(page.getByPlaceholder("What needs to be done?")).toBeVisible();
  });

  test("todomvc with items", async ({ page }) => {
    await page.goto("https://demo.playwright.dev/todomvc");
    const newTodo = page.getByPlaceholder("What needs to be done?");
    await expect(newTodo).toBeVisible();
    for (const item of ["buy some cheese", "feed the cat"]) {
      await newTodo.fill(item);
      await newTodo.press("Enter");
    }
    await expect(page.getByTestId("todo-title")).toHaveCount(2);
  });
});
