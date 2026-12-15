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
