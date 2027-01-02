import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { fixture, INPUT } from "../../../tests/helpers/settingsHome";
import { asAPagePress, pagePressesAskDevicesWhen } from "../fork_pagePress";
import { moveSecretsHost } from "./secrets";

// Intent: the fork's Page approvals part of the plan the captain approved for
// "I can do all the consent things from any device that I determine is a part
// of my network": a move of the first mate pressed on a web view page raised
// Touch ID or the password on the first mate's computer's screen, where nobody
// is, to send the Secrets along. A page's move reads that its Secrets stay,
// as a window that cannot approve a transfer reads it, so the move asks no
// confirmation there; the first mate's own window still takes them along.
// The Secrets controller and its owner are real over disposable custody, and
// the system confirmation is a counting stand-in.
afterEach(() => pagePressesAskDevicesWhen(() => true));

describe("whether a move's Secrets go along, read for a web view page", () => {
  const home = async () => {
    const f = fixture();
    await f.settings.put(INPUT);
    const moving = moveSecretsHost(scratchDir("fork-page-move-"), f.settings, () => true);
    return { f, moving };
  };

  it("keeps the Secrets on this computer for a page, and sends them along for this computer's own window", async () => {
    const { f, moving } = await home();

    expect(await asAPagePress(() => moving.ready())).toBe("no-approver");
    expect(await moving.ready()).toBe("ready");
    expect(f.confirms()).toBe(0);
  });

  it("reads a page as this computer's own window once the switch is off", async () => {
    const { moving } = await home();
    pagePressesAskDevicesWhen(() => false);

    expect(await asAPagePress(() => moving.ready())).toBe("ready");
  });
});
