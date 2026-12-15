declare module "@lambdatest/playwright-driver" {
  import type { Page } from "@playwright/test";
  export function smartuiSnapshot(
    page: Page,
    name: string,
    options?: Record<string, unknown>
  ): Promise<void>;
}
