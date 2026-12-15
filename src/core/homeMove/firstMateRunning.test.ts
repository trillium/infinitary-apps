import { createServer } from "node:net";
import { join } from "node:path";
import { createKeyIdentity } from "@core/devices/identity";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openLocalDoor } from "../connection/localDoor";
import { firstMateAnswers } from "./arriving";

/**
 * Take over and moving the first mate here ask this computer's local-door
 * folder whether a first mate runs (docs/devices.md): a window app's own door
 * (docs/connection.md, "The window's own door") opens the same folder while it
 * controls another first mate, and must answer no.
 */
describe("whether a first mate runs where a window's door is open", () => {
  /** A listener standing for either door's port. */
  async function listening() {
    const server = createServer((socket) => socket.destroy());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    return { address: `127.0.0.1:${port}`, close: () => server.close() };
  }

  it("says no for a window's door and yes for a first mate's at the same address", async () => {
    const dir = join(scratchDir("infinitary-door-folder-"), "local-door");
    const port = await listening();
    const cert = createKeyIdentity("a door").cert;

    const window = openLocalDoor(dir, port.address, cert, undefined, true);
    expect(await firstMateAnswers(dir)).toBe(false);
    window.close();

    const first = openLocalDoor(dir, port.address, cert);
    expect(await firstMateAnswers(dir)).toBe(true);
    first.close();
    port.close();
  });
});
