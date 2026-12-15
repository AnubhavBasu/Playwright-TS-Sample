/**
 * Add the file in your test suite to run tests on LambdaTest.
 * Import `test` object from this file in the tests.
 */

import * as base from "@playwright/test";
import * as path from "node:path";
import { chromium } from "playwright";
import { smartuiSnapshot } from "@lambdatest/playwright-driver";

// Reject if `promise` does not settle within `ms`.
const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    promise.then(
      (value) => (clearTimeout(timer), resolve(value)),
      (error) => (clearTimeout(timer), reject(error))
    );
  });

/**
 * Take a SmartUI snapshot once the page has fully loaded and settled.
 * Safe to call when SmartUI is not running: it logs a note and returns.
 */
export async function smartuiCapture(page: base.Page, name: string) {
  if (page.isClosed()) return;
  await page.waitForLoadState("load", { timeout: 30000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  // Fonts and images, which networkidle does not guarantee.
  // Lazy-loaded images below the fold never load until scrolled to, so skip
  // them and cap the whole wait; this must never block the test teardown.
  await withTimeout(
    page.evaluate(async () => {
      const settled = (async () => {
        await document.fonts.ready;
        await Promise.all(
          Array.from(document.images)
            .filter((img) => !img.complete && img.loading !== "lazy")
            .map(
              (img) =>
                new Promise((resolve) => {
                  img.addEventListener("load", resolve, { once: true });
                  img.addEventListener("error", resolve, { once: true });
                })
            )
        );
      })();
      await Promise.race([settled, new Promise((r) => setTimeout(r, 8000))]);
    }),
    10000
  ).catch(() => {});
  await page.waitForTimeout(500); // let animations and late renders finish
  try {
    await withTimeout(smartuiSnapshot(page, name), 60000);
  } catch (error) {
    console.warn(`SmartUI snapshot skipped for "${name}": ${(error as Error).message}`);
  }
}

// Snapshot the final state of every test, but only in a `smartui exec` run.
const autoSnapshot = async (
  page: base.Page,
  testInfo: base.TestInfo,
  fileName: string | undefined
) => {
  if (!process.env.PROJECT_TOKEN) return;
  await smartuiCapture(page, `${fileName} › ${testInfo.title}`);
};

// ---------------------------------------------------------------------------
// LambdaTest Test Manager (TMS) linking
// ---------------------------------------------------------------------------
// Links each LambdaTest-executed Playwright test to its corresponding Test
// Case in LambdaTest Test Manager via the `project` + `tms.tc_id` LT:Options
// capabilities, per:
// https://www.lambdatest.com/support/docs/automated-test-cases-with-ai/
//
// IMPORTANT:
// - `project` must match the Test Manager PROJECT NAME exactly (not the
//   project id). Confirmed as "AB-Demo-TestManager-Project" for Test Manager
//   project id 01JBVQ5XA1CKB2TH3QSJ6KX2VE; override via LT_TM_PROJECT_NAME if
//   it's ever renamed, or the run will silently land in "LambdaTest Default
//   Project".
// - `tms.tc_id` must match an EXISTING Test Case id (e.g. "TC-95668") in that
//   project. Each run links to exactly one test case, so this is keyed by
//   Playwright's exact test title below.
// - Test Case IDs confirmed from Test Manager project 01JBVQ5XA1CKB2TH3QSJ6KX2VE,
//   folder "Awaze" (https://test-manager.lambdatest.com/projects/01JBVQ5XA1CKB2TH3QSJ6KX2VE/test-cases).
//   If a new test is added without a matching Test Case, map it to "" -- a
//   blank entry is simply omitted from the capability (see modifyCapabilities)
//   rather than sent as an empty string.
const LT_TM_PROJECT_NAME = process.env.LT_TM_PROJECT_NAME || "AB-Demo-TestManager-Project";

const TEST_CASE_IDS: Record<string, string> = {
  "verify menu items": "TC-128168",
  "verify default global settings": "TC-128169",
  "verify default features": "TC-128174",
  "reset settings": "TC-128175",
  "download result": "TC-128176",
  "open svg": "TC-128177",
};

interface LTOptions {
  platform: string;
  build: string;
  name: string;
  user: string | undefined;
  accessKey: string | undefined;
  network: boolean;
  video: boolean;
  console: boolean;
  tunnel: boolean;
  tunnelName: string;
  geoLocation: string;
  project?: string;
  "tms.tc_id"?: string;
}

interface Capabilities {
  browserName: string;
  browserVersion: string;
  "LT:Options": LTOptions;
}

// LambdaTest capabilities
const capabilities: Capabilities = {
  browserName: "Chrome", // Browsers allowed: `Chrome`, `MicrosoftEdge`, `pw-chromium`, `pw-firefox` and `pw-webkit`
  browserVersion: "latest",
  "LT:Options": {
    platform: "Windows 10",
    build: "Playwright Build",
    name: "Playwright Test",
    user: process.env.LT_USERNAME,
    accessKey: process.env.LT_ACCESS_KEY,
    network: true,
    video: true,
    console: true,
    tunnel: false, // Add tunnel configuration if testing locally hosted webpage
    tunnelName: "", // Optional
    geoLocation: '', // country code can be fetched from https://www.lambdatest.com/capabilities-generator/
  },
};

// Patching the capabilities dynamically according to the project name.
const modifyCapabilities = (
  configName: string,
  testName: string,
  testTitle: string
) => {
  let config = configName.split("@lambdatest")[0];
  let [browserName, browserVersion, platform] = config.split(":");
  capabilities.browserName = browserName
    ? browserName
    : capabilities.browserName;
  capabilities.browserVersion = browserVersion
    ? browserVersion
    : capabilities.browserVersion;
  capabilities["LT:Options"]["platform"] = platform
    ? platform
    : capabilities["LT:Options"]["platform"];
  capabilities["LT:Options"]["name"] = testName;

  // Link this run to its Test Manager project, when configured.
  if (LT_TM_PROJECT_NAME) {
    capabilities["LT:Options"]["project"] = LT_TM_PROJECT_NAME;
  } else {
    delete capabilities["LT:Options"]["project"];
  }

  // Link this run to its Test Manager test case, when one is mapped.
  const tcId = TEST_CASE_IDS[testTitle];
  if (tcId) {
    capabilities["LT:Options"]["tms.tc_id"] = tcId;
  } else {
    delete capabilities["LT:Options"]["tms.tc_id"];
  }
};

const test = base.test.extend({
  // Do not destructure the built-in `page`/`browser` fixtures here: doing so
  // launches a local browser even for LambdaTest projects.
  page: async ({ playwright }, use, testInfo) => {
    // Configure LambdaTest platform for cross-browser testing
    let fileName = testInfo.file.split(path.sep).pop();
    if (testInfo.project.name.match(/lambdatest/)) {
      modifyCapabilities(
        testInfo.project.name,
        `${testInfo.title} - ${fileName}`,
        testInfo.title
      );

      const browser = await chromium.connect({
        wsEndpoint: `wss://cdp.lambdatest.com/playwright?capabilities=${encodeURIComponent(
          JSON.stringify(capabilities)
        )}`,
      });

      const ltPage = await browser.newPage(testInfo.project.use);
      await use(ltPage);
      await autoSnapshot(ltPage, testInfo, fileName);

      const testStatus = {
        action: "setTestStatus",
        arguments: {
          status: testInfo.status,
          remark: testInfo.error?.stack || testInfo.error?.message,
        },
      };
      await ltPage.evaluate(() => {},
      `lambdatest_action: ${JSON.stringify(testStatus)}`);
      await ltPage.close();
      await browser.close();
    } else {
      // Run tests in local in case of local config provided
      const { browserName = "chromium", channel, headless } = testInfo.project.use;
      const localBrowser = await playwright[browserName].launch({ channel, headless });
      const localPage = await localBrowser.newPage(testInfo.project.use);
      await use(localPage);
      await autoSnapshot(localPage, testInfo, fileName);
      await localBrowser.close();
    }
  },
});

export default test;
