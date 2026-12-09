// Shared helpers for the end-to-end tests.
import type { Page } from "puppeteer-core";

export const log = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export const textOf = (page: Page): Promise<string> =>
  page.evaluate(() => document.body.textContent ?? "");

export const waitForText = async (page: Page, text: string): Promise<void> => {
  await page
    .waitForFunction(
      (wanted: string) => document.body.textContent?.includes(wanted) ?? false,
      // Interval polling: animation frames never fire in an unfocused window.
      { timeout: 30_000, polling: 250 },
      text,
    )
    .catch(async (error: unknown) => {
      log(`waiting for "${text}", popup shows: ${await textOf(page)}`);
      throw error;
    });
};
