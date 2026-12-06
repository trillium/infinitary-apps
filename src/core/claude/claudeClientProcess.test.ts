import { describe, expect, it } from "vitest";
import { CLIENT_TOKEN_DESCRIPTOR, claudeClientSpawn } from "./claudeClientProcess";

/**
 * Review of INA-16 (warning 5): a setup token reaches the client on an
 * inherited pipe, never in an environment its shells inherit.
 */

const TOKEN = "stand-in-token-for-the-pipe";

async function run(token: string | undefined): Promise<{ out: string; env: string }> {
  const spawned = claudeClientSpawn({ ...(token ? { token } : {}) })({
    command: process.execPath,
    args: [
      "-e",
      `const fs=require("fs");let t="";try{t=fs.readFileSync(${CLIENT_TOKEN_DESCRIPTOR},"utf8")}catch{}
process.stdout.write(JSON.stringify({t,env:Object.values(process.env).join("|")}))`,
    ],
    env: { PATH: process.env.PATH ?? "" },
    signal: new AbortController().signal,
  });
  let out = "";
  spawned.stdout.setEncoding("utf8");
  spawned.stdout.on("data", (chunk: string) => {
    out += chunk;
  });
  await new Promise<void>((resolve) => spawned.on("exit", () => resolve()));
  const parsed = JSON.parse(out) as { t: string; env: string };
  return { out: parsed.t, env: parsed.env };
}

describe("the client's process", () => {
  it("hands a setup token to the client on descriptor 3 and not in its environment", async () => {
    const got = await run(TOKEN);
    expect(got.out).toBe(TOKEN);
    expect(got.env).not.toContain(TOKEN);
  });

  it("opens no token descriptor when there is no token", async () => {
    expect((await run(undefined)).out).toBe("");
  });
});
