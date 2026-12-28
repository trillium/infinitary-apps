import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import type { LaunchedApp } from "./launch";

/** Asks the run for its link as the command the log names does: once, with the key it wrote. */
export async function askLink(app: LaunchedApp, port: number): Promise<Response> {
  const keyFile = join(app.userDataDir, "web-view", "key");
  for (let attempt = 0; attempt < 200; attempt++) {
    if (existsSync(keyFile)) {
      const [name, value] = readFileSync(keyFile, "utf8").trim().split(": ");
      return fetch(`http://127.0.0.1:${port}/web-view/link`, {
        method: "POST",
        headers: { [name as string]: value as string },
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The web view wrote no key for its link.");
}

export async function linkOf(app: LaunchedApp, port: number): Promise<string> {
  const answer = await askLink(app, port);
  expect(answer.status).toBe(200);
  const link = (await answer.text()).trim().split("\n")[0] ?? "";
  // Shown once: a second ask is refused.
  expect((await askLink(app, port)).status).toBe(410);
  return link;
}
