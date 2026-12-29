/**
 * INF-2394: fixture ownership follows the product reader.
 * @journey-area src/core/forge/signInStore.ts
 */
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STUB_LOGIN } from "./githubStub";

/**
 * A GitHub sign-in whose lasting value Secrets keeps, exactly where the home
 * keeps one (`userData/forges/github.com/sign-in.json`, 0700 and 0600): the
 * file names the Secrets entry and holds no token, so every read of the
 * sign-in goes through Secrets.
 */
export function seedGitHubSignInKeptInSecrets(userDataDir: string, entry: string): void {
  const dir = join(userDataDir, "forges", "github.com");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(join(userDataDir, "forges"), 0o700);
  writeFileSync(
    join(dir, "sign-in.json"),
    `${JSON.stringify({ token: "", secret: entry, scopes: ["repo"], login: STUB_LOGIN, createdAt: 1 })}\n`,
    { mode: 0o600 },
  );
}
