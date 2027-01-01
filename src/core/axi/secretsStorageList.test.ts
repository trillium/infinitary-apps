import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { decode } from "@toon-format/toon";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { bundleAxiProcess } from "../../../tests/helpers/axiProcessBundle";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { stalledReads } from "../../../tests/helpers/stalledReads";
import { hostEnv } from "../hostEnv";
import { SECRETS_STORAGE_WORDS } from "../secrets/commandWords";
import { ProtectedSecrets } from "../secrets/protected";
import { SECRETS_COMMAND } from "../secrets/requests";
import { SecretsSettings } from "../secrets/settings";
import { forkChildProcess } from "../sql/forkChildProcess";
import { AxiChannel } from "./channel";

// Intent: SCR-1533, FORK-441's piece "secrets-storage-states": a crewmate's
// `list` on a store opened while locked or unreadable answered `[]`, which
// reads as nothing kept. It answers the typed state beside the list, and the
// words naming the repair. Custody is the disposable stand-in; the command
// process, the channel and the controller are real.
const BIN_DIR = resolve(__dirname, "../../../resources/axi-bin");
vi.setConfig({ testTimeout: 15_000 });

let entry: string;
const channels: AxiChannel[] = [];
beforeAll(async () => {
  entry = await bundleAxiProcess();
}, 60_000);
afterEach(() => {
  for (const channel of channels.splice(0)) channel.close();
});

async function store(state: "open" | "locked" | "unavailable") {
  const custody = disposableCustody();
  const dir = scratchDir("secret-storage-list-");
  const settings = new SecretsSettings({
    open: (initialize) =>
      ProtectedSecrets.open({
        dir,
        custody,
        initialize,
        environment: () => ({}),
        authentication: { available: async () => true, confirm: async () => true },
      }),
    raise: () => {},
    withdraw: () => {},
    changed: () => {},
  });
  if (state === "open")
    await settings.put({
      ref: "webhook",
      label: "Webhook secret",
      value: "whsec_invented",
      expectedVersion: 0,
      expectedRevision: null,
      environment: "",
    });
  custody.state = state;
  const channel = await AxiChannel.open({
    spawner: forkChildProcess(entry),
    binDir: BIN_DIR,
    version: "9.9.9-test",
    keysDir: scratchDir("secret-storage-list-channel-"),
  });
  channels.push(channel);
  const grant = channel.grant("list-task", { secrets: settings.commandFor({ task: "list-task" }) });
  const env = { PATH: [...grant.path, hostEnv().PATH ?? ""].join(":"), ...grant.env };
  const list = async () => {
    const { stdout } = await promisify(execFile)("/bin/sh", ["-c", SECRETS_COMMAND], { env });
    return decode(stdout) as Record<string, unknown>;
  };
  return { custody, list };
}

const list = async (state: "open" | "locked" | "unavailable") => (await store(state)).list();

describe("the command's list names where storage stands", () => {
  it("answers open beside the kept secrets, and locked or key-unreadable with the repair beside an empty list", async () => {
    const open = await list("open");
    expect(open.storage).toBe("open");
    expect(open.secrets).toHaveLength(1);
    expect(open.help).toBeUndefined();
    expect(await list("locked")).toMatchObject({
      storage: "locked",
      help: SECRETS_STORAGE_WORDS.locked,
    });
    expect(await list("unavailable")).toMatchObject({
      storage: "key-unreadable",
      help: SECRETS_STORAGE_WORDS.keyUnreadable,
    });
  });

  it("still lists the kept secrets when the storage reading waits behind a stalled store", async () => {
    const { custody, list } = await store("open");
    const k = stalledReads(custody);
    const listed = list();
    await vi.waitFor(() => expect(k.waiting()).toBe(1), { timeout: 10_000 });
    k.over();
    const answer = await listed;
    expect(answer.secrets).toHaveLength(1);
    expect(answer.storage).toBeUndefined();
    await k.wake();
  });
});
