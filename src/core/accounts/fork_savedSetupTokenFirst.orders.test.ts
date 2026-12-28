import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DeviceView } from "@shared/devices";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LISTED, ownStore } from "../../../tests/helpers/computerContract";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { DeviceOutOfReachError } from "../connection/connection";
import { CONTRACT_CHANGES } from "../connection/contractChanges";
import { DeviceSignIns } from "../devices/deviceSignIns";
import type { HeldForges } from "../helper/forges";
import { SignInHost } from "../helper/signIns";

/**
 * The captain's words on the weekly plan, part setup-token-first: a saved
 * setup token is tried on the computer whose sign-in is missing, and is
 * never printed or logged. Real parts: the home's `DeviceSignIns`, the
 * computer's `SignInHost` and a scratch token folder. Stand-ins: the link
 * between them, and the adoption, which a test sets to join the file to the
 * account or not. Every token is a stand-in.
 */

const MINI: DeviceView = { id: "mini", kind: "work", name: "Mac mini", pairedAt: 1 };
const NO_FORGES = { signIns: [], hosts: [] };
const TOKEN = "sk-ant-oat01-stand-in-token-not-real-0123456789";
const NAME = "alex@example.com";

const closes: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const close of closes.splice(0).reverse()) await close();
  vi.restoreAllMocks();
});

async function world(options: {
  joins: boolean;
  clientReads?: boolean;
  held?: string | undefined;
}) {
  const { vault } = await ownStore("infinitary-saved-token-orders-");
  const tokenDir = scratchDir("infinitary-saved-token-folder-");
  const adopted: boolean[] = [];
  const setupTokens = {
    has: () => options.joins,
    token: () => options.held,
  };
  let signIns: DeviceSignIns | undefined;
  const host = new SignInHost({
    accounts: {
      vault: Object.create(vault, { setupTokens: { value: setupTokens } }),
      tokenDir,
      adoptTokens: async () => {
        adopted.push(existsSync(join(tokenDir, `${NAME}.token`)));
      },
      providers: () => [],
      allowance: () => null,
      readAllowance: async () => null,
      setKeepGoingOnCredits: () => {},
      noteCutOff: () => {},
      recordClaudeRateLimit: () => {},
      checkReader: async () => ({ ok: false, reason: "reader_failed" }),
      setAllowanceReader: () => {},
      accountList: LISTED,
      recordTokenReading: () => {},
      close: () => {},
    },
    clientReadsSetupToken: async () => options.clientReads !== false,
    forges: { view: () => NO_FORGES, cancel: () => {} } as unknown as HeldForges,
    tell: async (channel: string, args: readonly unknown[]) => {
      if (!signIns) throw new DeviceOutOfReachError();
      const [said] = args as [never];
      return channel === "inf:work:sign-ins" ? signIns.changed(MINI.id, said) : { ok: true };
    },
    log: () => {},
    homeChanges: () => CONTRACT_CHANGES.names,
  } as never);
  signIns = new DeviceSignIns({
    devices: () => [MINI],
    work: {
      ask: (_deviceId, channel, args) => host.answer(channel, args),
      onWorkDevice: () => () => {},
      inReach: () => true,
      version: () => ({
        contract: "16.0.0",
        takesWork: true,
        changes: [...CONTRACT_CHANGES.names],
      }),
    },
    emit: () => {},
    broadcastEvent: () => {},
  });
  const there = signIns;
  closes.push(async () => {
    there.dispose();
    await host.close();
  });
  return { signIns: there, tokenDir, adopted };
}

describe("a saved setup token sent to the computer whose sign-in is missing", () => {
  it("keeps the token mode 600 in that computer's folder once its adoption joins the account", async () => {
    const w = await world({ joins: true });
    await expect(w.signIns.trySavedSetupToken(MINI.id, "alex", NAME, TOKEN)).resolves.toBe(
      "placed",
    );
    const file = join(w.tokenDir, `${NAME}.token`);
    expect(readFileSync(file, "utf8")).toBe(`${TOKEN}\n`);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("leaves no token file there when the adoption did not join the account", async () => {
    const w = await world({ joins: false });
    await expect(w.signIns.trySavedSetupToken(MINI.id, "alex", NAME, TOKEN)).resolves.toBe(
      "refused",
    );
    expect(existsSync(join(w.tokenDir, `${NAME}.token`))).toBe(false);
    expect(w.adopted).toEqual([true, false]);
  });

  it("refuses without writing when that computer's client cannot read a setup token", async () => {
    const w = await world({ joins: true, clientReads: false });
    await expect(w.signIns.trySavedSetupToken(MINI.id, "alex", NAME, TOKEN)).resolves.toBe(
      "refused",
    );
    expect(existsSync(join(w.tokenDir, `${NAME}.token`))).toBe(false);
  });

  it("reads a saved token off the computer that holds it, and none when it holds none", async () => {
    const held = await world({ joins: true, held: TOKEN });
    await expect(held.signIns.readSavedSetupToken(MINI.id, "alex")).resolves.toBe(TOKEN);
    const none = await world({ joins: true, held: undefined });
    await expect(none.signIns.readSavedSetupToken(MINI.id, "alex")).resolves.toBeUndefined();
  });

  it("logs only an error's name when the order fails with the token in its message", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const signIns = new DeviceSignIns({
      devices: () => [MINI],
      work: {
        ask: async () => {
          throw new Error(`connection dropped while sending ${TOKEN}`);
        },
        onWorkDevice: () => () => {},
        inReach: () => true,
        version: () => ({
          contract: "16.0.0",
          takesWork: true,
          changes: [...CONTRACT_CHANGES.names],
        }),
      },
      emit: () => {},
      broadcastEvent: () => {},
    });
    closes.push(() => signIns.dispose());
    await expect(signIns.trySavedSetupToken(MINI.id, "alex", NAME, TOKEN)).resolves.toBe("refused");
    await expect(signIns.readSavedSetupToken(MINI.id, "alex")).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls.flat().join("\n")).not.toContain(TOKEN);
  });

  it("asks no older computer: one that does not list the change is refused before anything is sent", async () => {
    const ask = vi.fn();
    const signIns = new DeviceSignIns({
      devices: () => [MINI],
      work: {
        ask,
        onWorkDevice: () => () => {},
        inReach: () => true,
        version: () => ({ contract: "16.0.0", takesWork: true, changes: [] }),
      },
      emit: () => {},
      broadcastEvent: () => {},
    });
    closes.push(() => signIns.dispose());
    expect(signIns.canTrySavedSetupToken(MINI.id)).toBe(false);
    await expect(signIns.trySavedSetupToken(MINI.id, "alex", NAME, TOKEN)).resolves.toBe("refused");
    expect(ask).not.toHaveBeenCalled();
  });
});
