import type { Page } from "@playwright/test";

/**
 * A message sent past the main box, which would bring the conversation up: the conversation takes a live card's
 * frame down, and the frame drawn again counts its updates from one and misses an end pushed meanwhile.
 */
export async function sendQuietly(page: Page, words: string): Promise<void> {
  await page.evaluate((sent) => window.infinitary.conversation.send(sent), words);
}
