# Testing Playwright with TS on LambdaTest

## Setup
* Clone the repo. Run `cd playwright-test-ts`
* Install Playwright `npx playwright install`
* Install Playwright Dep `npx playwright install-deps`
* Install dependencies. Run `npm install`

## Running your tests
- To run a single test, run 
  ```npm run test```

## Visual testing with LambdaTest SmartUI
Every test is snapshotted automatically at its end, after the page has fully loaded (load, network idle, fonts and images). This happens only in a `smartui exec` run, and is implemented in `lambdatest-setup.ts`. For extra snapshots mid-test, call `smartuiCapture(page, "name")` imported from `../lambdatest-setup`. Configuration is in `.smartui.json`.

1. Set your credentials and SmartUI project token (never commit the token):
   ```
   export LT_USERNAME="<your username>"
   export LT_ACCESS_KEY="<your access key>"
   export PROJECT_TOKEN="<your SmartUI project token>"
   ```
   SmartUI renders snapshots locally, so install the matching browsers once: `npx playwright install chromium firefox webkit`.
2. Run the SmartUI tests (the `pw-webkit:...Windows 10` project is excluded because LambdaTest never starts a session for it):
   ```npm run test:smartui```

   This runs `npx smartui --config .smartui.json exec -- npx playwright test tests/visual-diff.spec.ts ...` (edit the spec path in `package.json` to target a different file).
3. To demo a visual diff: run `npm run test:smartui` once (baseline), then `npm run test:smartui:changed`. The second run injects a red banner and a changed heading into `https://www.testmuai.com/` (see `tests/visual-diff.spec.ts`), and the SmartUI dashboard shows the difference against the baseline.
4. Open the build in the SmartUI dashboard (link printed in the console) to review diffs against the baseline.

## CI/CD: LambdaTest Test Manager sync

`.github/workflows/playwright-test-manager.yml` runs `tests/download.spec.ts` on every push/PR to `main` (and on manual dispatch), then syncs results into LambdaTest Test Manager via `scripts/test_manager_ci_sync.py`:

1. Each test's outcome (aggregated across all LambdaTest browser/platform projects it ran under) updates its mapped Test Manager test case instance in the current test run.
2. The overall test run status is then set to `Passed` or `Failed`.

Set these in the repo's **Settings > Secrets and variables > Actions**:
- Secrets: `LT_USERNAME`, `LT_ACCESS_KEY`
- Variables: `LT_PROJECT_ID` (Test Manager project id, e.g. `01JBVQ5XA1CKB2TH3QSJ6KX2VE`)

By default the workflow auto-selects the most recently created test run in `LT_PROJECT_ID`. To target a specific one instead, run the workflow manually (`workflow_dispatch`) with a `test_run_id` input.

`TEST_CASE_IDS` is defined in both `lambdatest-setup.ts` (for the `tms.tc_id` capability) and `scripts/test_manager_ci_sync.py` (for matching results back to instances) — keep the two in sync when adding test cases.
