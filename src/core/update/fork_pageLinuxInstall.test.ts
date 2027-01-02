import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { asAPagePress, pagePressesAskDevicesWhen } from "../fork_pagePress";
import { createLinuxInstaller, type LinuxInstallPlan } from "./linuxInstall";

// Intent: the fork's Page approvals part of the plan the captain approved for
// "I can do all the consent things from any device that I determine is a part
// of my network": "No press from a page opens a prompt, a dialog or a
// terminal" on the first mate's computer's screen. A deb or rpm install asks
// for the system password through pkexec on that screen, so a page's Install
// installs nothing and says where to install; the computer's own window still
// asks it. The installer is real, with a recording stand-in for pkexec.
const BUILD = "the new build's bytes";
afterEach(() => pagePressesAskDevicesWhen(() => true));

function installer() {
  const dataRoot = join(scratchDir("fork-page-linux-install-"), "data");
  mkdirSync(dataRoot, { recursive: true });
  const spawnImpl = vi.fn(() => {
    throw new Error("pkexec would open the password prompt");
  });
  const install = createLinuxInstaller({
    dataRoot,
    fetchImpl: vi.fn(async () => new Response(BUILD)),
    env: () => ({}),
    relaunch: vi.fn(),
    spawnImpl: spawnImpl as never,
  });
  const plan: LinuxInstallPlan = {
    package: "deb",
    version: "0.6.3",
    channel: "stable",
    download: {
      url: "https://example.invalid/Infinitary-0.6.3.deb",
      sha256: createHash("sha256").update(BUILD).digest("hex"),
    },
  };
  return { install, plan, spawnImpl };
}

describe("a Linux package install pressed on a web view page", () => {
  it("runs no pkexec and says where to install, while the window's own install still asks", async () => {
    const f = installer();
    const beforeReplace = vi.fn(async () => {});

    await expect(asAPagePress(() => f.install(f.plan, beforeReplace))).rejects.toThrow(
      m.updatePagePressRoot({ computer: "the computer where your first mate lives" }),
    );
    expect(f.spawnImpl).not.toHaveBeenCalled();
    expect(beforeReplace).not.toHaveBeenCalled();

    await expect(f.install(f.plan, beforeReplace)).rejects.toThrow("pkexec would open");
    expect(f.spawnImpl).toHaveBeenCalledTimes(1);
  });
});
