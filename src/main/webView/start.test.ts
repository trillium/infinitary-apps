import { describe, expect, it } from "vitest";
import { webViewSwitchKind } from "./start";

const installed = {
  packaged: true,
  isolated: false,
  ownDataFolder: true,
  runsFirstMate: true,
  besideRun: false,
  networkOpen: true,
};

describe("which web view switch a process has", () => {
  it("serves by default where an installed app runs the home's own first mate, windowless or not", () => {
    expect(webViewSwitchKind(installed)).toBe("default");
  });

  it("opens no server beside a command, and shows the command's instead", () => {
    expect(webViewSwitchKind({ ...installed, runsFirstMate: false, besideRun: true })).toBe(
      "beside",
    );
  });

  it("stays off unless asked for a development run, an isolated home and another account's data", () => {
    expect(webViewSwitchKind({ ...installed, packaged: false })).toBe("ordinary");
    expect(webViewSwitchKind({ ...installed, isolated: true })).toBe("ordinary");
    expect(webViewSwitchKind({ ...installed, ownDataFolder: false })).toBe("ordinary");
  });

  it("stays off unless asked for a view of another computer", () => {
    expect(webViewSwitchKind({ ...installed, runsFirstMate: false })).toBe("ordinary");
  });

  it("stays off unless asked where the organization's policy leaves no network kind open", () => {
    expect(webViewSwitchKind({ ...installed, networkOpen: false })).toBe("ordinary");
    expect(
      webViewSwitchKind({
        ...installed,
        networkOpen: false,
        runsFirstMate: false,
        besideRun: true,
      }),
    ).toBe("beside");
  });
});
