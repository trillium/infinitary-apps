import { expect } from "@playwright/test";
import type { LaunchedApp } from "./launch";
import { APP_CATALOG_PROMPT_MARKER, MOCK_FM_DONE_TEXT } from "./mockProvider";
import { promptInput } from "./prompt";

/**
 * Words typed in one app's window that a first mate in another app answers
 * (docs/e2e-contracts.md). `askFirstmate` reads the events and the saved
 * record of the app that was typed in, which a controlling window's app does
 * not keep.
 */
export async function say(app: LaunchedApp, text: string, call: Record<string, unknown>) {
  const input = promptInput(app.page);
  await input.fill(`${text} ${APP_CATALOG_PROMPT_MARKER}${JSON.stringify(call)}`);
  await input.press("Enter");
  // An act can open Settings in the prompt's place before this first looks, so a prompt that is gone has sent its words too.
  const unsent = () =>
    input.evaluateAll((fields) =>
      fields.map((field) => (field as HTMLTextAreaElement).value).join(""),
    );
  await expect.poll(unsent, { timeout: 60_000 }).toBe("");
}

/** The first mate's answer to words that said `text`: the turn has ended, so any act it made has landed. */
export async function answered(home: LaunchedApp, text: string) {
  await expect
    .poll(
      async () => {
        const turn = await home.page.evaluate(() => window.infinitary.conversation.lastTurn());
        return (turn?.you ?? "").includes(text) && turn?.reply?.text === MOCK_FM_DONE_TEXT;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
}
