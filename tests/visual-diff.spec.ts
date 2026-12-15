import test from "../lambdatest-setup";
import { expect } from "@playwright/test";

/**
 * SmartUI visual-diff demo.
 *
 * 1. Run `npm run test:smartui`          -> baseline build (page as it is).
 * 2. Run `npm run test:smartui:changed`  -> same snapshot names, but a visible
 *    UI change is injected, so the SmartUI dashboard shows a diff against the baseline.
 *
 * The snapshot name is identical in both runs; that is what lets SmartUI compare them.
 * The snapshot is taken automatically at the end of the test (see lambdatest-setup.ts).
 */
const UI_CHANGE = process.env.UI_CHANGE === "1";

test.describe("Visual diff demo", () => {
  test("testmuai home page", async ({ page }) => {
    await page.goto("https://www.testmuai.com/");
    await expect(page.locator("body")).toBeVisible();

    if (UI_CHANGE) {
      await page.evaluate(() => {
        // 1. A red banner at the very top of the page.
        const banner = document.createElement("div");
        banner.textContent = "UI CHANGE: this banner was not in the baseline";
        banner.style.cssText =
          "background:#d32f2f;color:#fff;font:700 20px sans-serif;padding:16px;text-align:center;";
        document.body.prepend(banner);

        // 2. Recolour and reword the main heading, when there is one.
        const h1 = document.querySelector("h1") as HTMLElement | null;
        if (h1) {
          h1.style.color = "#d32f2f";
          h1.textContent = `${h1.textContent} (changed)`;
        }
      });
    }
  });
});
