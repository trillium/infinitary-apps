import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  keylessPeerFor,
  machineNameOf,
  machineNamer,
  OWNER_ANSWER_MS,
  OWNER_COMMAND_MS,
  ownedAsYou,
  ownerCheck,
  runTailscale,
  type TailscaleRun,
  tailscaleCli,
} from "./tailnetOwner";

/** The shape `tailscale status --json` answers, trimmed to what the check reads. */
const status = { Self: { ID: "nSELF1CNTRL", UserID: 1001, HostName: "host-a" } };

/** The shape `tailscale whois --json <address>` answers for a device of the captain's, with no tags. */
const ownDevice = {
  Node: { ID: 2002, StableID: "nOTHER2CNTRL", User: 1001, Name: "laptop.example-tailnet.ts.net." },
  UserProfile: { ID: 1001, LoginName: "person@example.com" },
};

describe("who a tailnet device is", () => {
  it("admits a device of the same user with no tags", () => {
    expect(ownedAsYou(status, ownDevice)).toBe(true);
  });

  it("admits a device whose tags are an empty list", () => {
    expect(ownedAsYou(status, { Node: { ...ownDevice.Node, Tags: [] } })).toBe(true);
  });

  it("refuses a device with any tag, even of the captain's user", () => {
    expect(ownedAsYou(status, { Node: { ...ownDevice.Node, Tags: ["tag:server"] } })).toBe(false);
  });

  it("refuses another user's device", () => {
    expect(ownedAsYou(status, { Node: { ...ownDevice.Node, User: 4242 } })).toBe(false);
  });

  it("refuses this Mac's own address, whose whois names the same device as status", () => {
    expect(ownedAsYou(status, { Node: { ...ownDevice.Node, StableID: "nSELF1CNTRL" } })).toBe(
      false,
    );
  });

  it("refuses when either answer leaves out the device id it compares", () => {
    expect(ownedAsYou({ Self: { UserID: 1001 } }, ownDevice)).toBe(false);
    expect(ownedAsYou(status, { Node: { User: 1001 } })).toBe(false);
    expect(ownedAsYou({ Self: { ID: "", UserID: 1001 } }, ownDevice)).toBe(false);
  });

  it("refuses when either answer does not name the users it compares", () => {
    expect(ownedAsYou({}, ownDevice)).toBe(false);
    expect(ownedAsYou({ Self: { UserID: "1001" } }, ownDevice)).toBe(false);
    expect(ownedAsYou(status, { UserProfile: ownDevice.UserProfile })).toBe(false);
    expect(ownedAsYou(status, null)).toBe(false);
  });
});

describe("the owner check", () => {
  /** A command stand-in that answers each Tailscale command from its arguments; it counts what it was asked. */
  function fakeRun(answers: { status?: unknown; whois?: unknown; fail?: boolean }) {
    const run = vi.fn<TailscaleRun>(async (_cli, args) => {
      if (answers.fail) throw new Error("exited 1");
      if (args[0] === "status") return JSON.stringify(answers.status);
      return JSON.stringify(answers.whois);
    });
    return run;
  }

  it("answers yes for the captain's own device and asks each command once per answer", async () => {
    const run = fakeRun({ status, whois: ownDevice });
    const check = ownerCheck({ cli: () => "/opt/homebrew/bin/tailscale", run, now: () => 0 });
    expect(await check("100.64.0.9")).toBe(true);
    expect(run).toHaveBeenCalledWith("/opt/homebrew/bin/tailscale", ["status", "--json"]);
    expect(run).toHaveBeenCalledWith("/opt/homebrew/bin/tailscale", [
      "whois",
      "--json",
      "100.64.0.9",
    ]);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("keeps a definitive answer for a minute, then asks again", async () => {
    let at = 0;
    const run = fakeRun({ status, whois: ownDevice });
    const check = ownerCheck({ cli: () => "/x/tailscale", run, now: () => at });
    await check("100.64.0.9");
    at = OWNER_ANSWER_MS - 1;
    expect(await check("100.64.0.9")).toBe(true);
    expect(run).toHaveBeenCalledTimes(2);
    at = OWNER_ANSWER_MS;
    expect(await check("100.64.0.9")).toBe(true);
    expect(run).toHaveBeenCalledTimes(4);
  });

  it("refuses with no Tailscale command on this Mac, and runs none", async () => {
    const run = fakeRun({ status, whois: ownDevice });
    const check = ownerCheck({ cli: () => null, run });
    expect(await check("100.64.0.9")).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses when a command fails, and asks again at once rather than keep the failure", async () => {
    const failing = fakeRun({ fail: true });
    let working: TailscaleRun = failing;
    const check = ownerCheck({
      cli: () => "/x/tailscale",
      run: (cli, args) => working(cli, args),
      now: () => 0,
    });
    expect(await check("100.64.0.9")).toBe(false);
    working = fakeRun({ status, whois: ownDevice });
    expect(await check("100.64.0.9")).toBe(true);
  });

  it("refuses an answer that does not read as JSON", async () => {
    const check = ownerCheck({
      cli: () => "/x/tailscale",
      run: async () => "not json",
    });
    expect(await check("100.64.0.9")).toBe(false);
  });

  it("refuses a device another user owns, and a tagged one of the captain's", async () => {
    const other = ownerCheck({
      cli: () => "/x/tailscale",
      run: fakeRun({ status, whois: { Node: { User: 9 } } }),
    });
    const tagged = ownerCheck({
      cli: () => "/x/tailscale",
      run: fakeRun({
        status,
        whois: { Node: { StableID: "nOTHER2CNTRL", User: 1001, Tags: ["tag:x"] } },
      }),
    });
    expect(await other("100.64.0.9")).toBe(false);
    expect(await tagged("100.64.0.9")).toBe(false);
  });
});

describe("the command's time limit", () => {
  it("ends a command that runs past the limit, and says so, rather than wait on it", async () => {
    const started = Date.now();
    await expect(runTailscale("/bin/sleep", ["30"])).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(OWNER_COMMAND_MS + 2000);
  });

  it("rejects a command that exits with an error", async () => {
    await expect(runTailscale("/usr/bin/false", [])).rejects.toThrow();
  });
});

describe("the keyless switch in front of the check", () => {
  it("asks the check while the switch is on, and answers what it answers", async () => {
    const check = vi.fn(async () => true);
    expect(await keylessPeerFor(() => true, check)("100.64.0.9")).toBe(true);
    expect(check).toHaveBeenCalledWith("100.64.0.9");
  });

  it("refuses every device, and asks no check, while the switch is off", async () => {
    const check = vi.fn(async () => true);
    expect(await keylessPeerFor(() => false, check)("100.64.0.9")).toBe(false);
    expect(check).not.toHaveBeenCalled();
  });
});

describe("the owner check's shared asks", () => {
  it("starts one pair of commands for asks that arrive while one is running", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const run = vi.fn<TailscaleRun>((_cli, args) =>
      args[0] === "status"
        ? Promise.resolve(JSON.stringify(status))
        : gate.then(() => JSON.stringify(ownDevice)),
    );
    const check = ownerCheck({ cli: () => "/fake/tailscale", run, now: () => 0 });
    const asks = [check("100.64.0.9"), check("100.64.0.9"), check("100.64.0.9")];
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    release();
    expect(await Promise.all(asks)).toEqual([true, true, true]);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("the command's environment", () => {
  it("passes TAILSCALE_BE_CLI=1 to the command, so the Mac app answers as a command", async () => {
    const out = await runTailscale("/usr/bin/env", []);
    expect(out.split("\n")).toContain("TAILSCALE_BE_CLI=1");
  });
});

describe("finding the command line", () => {
  it("finds nothing on an empty search path, so every device is refused", () => {
    expect(tailscaleCli({ PATH: "" }, "linux")).toBeNull();
  });

  it("finds the program on the search path", () => {
    const dir = scratchDir("tailscale-cli-");
    const program = join(dir, "tailscale");
    writeFileSync(program, "#!/bin/sh\n");
    chmodSync(program, 0o755);
    expect(tailscaleCli({ PATH: dir }, "linux")).toBe(program);
  });
});

describe("finding the command under a launch agent", () => {
  // Source: FORK-804's error finding: a Dock or launch-agent start has no search path for Homebrew's
  // tailscale, so the lookup must read the host's path, which names the installer folders.
  it("finds the command in an installer folder although the search path names none", () => {
    const saved = { PATH: process.env.PATH, HOME: process.env.HOME };
    const home = scratchDir("tailscale-launch-home-");
    const folder = join(home, ".local", "bin");
    mkdirSync(folder, { recursive: true });
    const program = join(folder, "tailscale");
    writeFileSync(program, "#!/bin/sh\n");
    chmodSync(program, 0o755);
    process.env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
    process.env.HOME = home;
    try {
      expect(tailscaleCli()).not.toBeNull();
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});

// Source: FORK-1806 part page-screens: a page's screen names the computer its tailnet address belongs to.
describe("the machine name of a page's computer", () => {
  it("reads Tailscale's computed name, else the first label of its DNS name, and none from an answer that names neither", () => {
    expect(machineNameOf({ Node: { ComputedName: "MacBook", Name: "x.ts.net." } })).toBe("MacBook");
    expect(machineNameOf(ownDevice)).toBe("laptop");
    expect(machineNameOf({ Node: {} })).toBeUndefined();
    expect(machineNameOf("nonsense")).toBeUndefined();
  });

  it("asks whois once a minute per address, never for loopback, and says none when the command fails", async () => {
    const run = vi.fn<TailscaleRun>(async () => JSON.stringify(ownDevice));
    let at = 0;
    const name = machineNamer({ cli: () => "tailscale", run, now: () => at });
    expect(await name("127.0.0.1")).toBeUndefined();
    expect(run).not.toHaveBeenCalled();
    expect(await name("100.64.0.9")).toBe("laptop");
    expect(await name("100.64.0.9")).toBe("laptop");
    expect(run).toHaveBeenCalledTimes(1);
    at = OWNER_ANSWER_MS;
    await name("100.64.0.9");
    expect(run).toHaveBeenCalledTimes(2);

    const failing = machineNamer({
      cli: () => "tailscale",
      run: async () => {
        throw new Error("exited 1");
      },
    });
    expect(await failing("100.64.0.10")).toBeUndefined();
    expect(await machineNamer({ cli: () => null })("100.64.0.11")).toBeUndefined();
  });
});
