import { join } from "node:path";
import { SECRET_GIVE_WORDS } from "@shared/secretGive";
import { secretKeepFields } from "@shared/secrets";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { AccountSetup, type SetupRequest } from "../accounts/fork_accountSetup";
import { fixture, vault } from "../pi/customApiAccountsFixture";
import { type GiveHome, home, stopPlaces } from "../secrets/givePlacesTestKit";
import { accountTools, connectionKeyFile } from "./fork_accountTools";

/**
 * FORK-383, the captain's words: "I want to say 'hey add the new glimmer
 * endpoint' and it just happens". Its review found that a server that needs a
 * key still needed a key file made by hand first; docs/secrets.md, "Asking to
 * keep a secret" and "The other places a key goes", are the app's own way to
 * ask for a key and hand it over, which these run for real: the jobs over a
 * real account store, a server that takes one key, and real Secrets with its
 * cards, with custody and the person's confirmation as stand-ins.
 */
vi.setConfig({ testTimeout: 20_000 });

afterEach(stopPlaces);

const KEY = "sk-glimmer-pasted-on-the-card";

/** The requests a custom connection's job sends, each answered by the account store itself. */
function requests(accounts: ReturnType<typeof vault>["vault"]): SetupRequest {
  const answers: Record<string, (...args: never[]) => unknown> = {
    "inf:accounts:custom:list": () => accounts.customViews(),
    "inf:accounts:custom:address": (baseUrl: string) => accounts.customAddress(baseUrl),
    "inf:accounts:custom:profiles": () => accounts.customProfiles(),
    "inf:accounts:custom:connect": (input: never) => accounts.customConnect(input),
    "inf:accounts:custom:check": (draft: string, model: string) =>
      accounts.customCheck(draft, model),
    "inf:accounts:custom:cancel": (draft: string) => accounts.customCancel(draft),
  };
  return (async (channel: string, args: never[]) => {
    const answer = answers[channel];
    if (!answer) throw new Error(`The job asked ${channel}.`);
    return answer(...args);
  }) as SetupRequest;
}

type Answer = Record<string, unknown> & {
  key?: string;
  give?: { secret: string; place: string; with: Record<string, string> };
};

async function given(lacks: string[] = []) {
  const h: GiveHome = home();
  const api = await fixture();
  api.takes(KEY);
  const world = vault();
  world.vault.keepCustomKeysIn(h.f.settings, (draft) => world.vault.customSave(draft, false));
  const jobs = new AccountSetup({ on: () => true });
  const keyFolder = join(scratchDir("connection-keys-"), "connection-keys");
  const asks = h.f.settings.firstMateAsks();
  const [tool] = accountTools({
    setup: (op) => jobs.handle(op, requests(world.vault), { publicHttp: false }),
    holds: (_service, kind) => !lacks.includes(kind),
    keyFolder,
    askForKey: asks.ask,
  });
  if (!tool) throw new Error("No tool is served.");
  const add = (more: Record<string, unknown> = {}) =>
    tool.run(
      {
        name: "glimmer",
        base_url: api.baseUrl,
        models: [{ id: "operator-model", context: 65536, max_output: 1024 }],
        allow_http: true,
        words: "hey add the new glimmer endpoint",
        ...more,
      },
      { service: "duet" },
    ) as Promise<Answer>;
  return {
    h,
    api,
    add,
    asks,
    connections: () => world.vault.customViews(),
    file: connectionKeyFile(keyFolder, api.baseUrl),
  };
}

describe("a connected program's connection to a server that needs a key", () => {
  it("gets the key the captain pastes on Infinitary's own card, with no file made by hand", async () => {
    const { h, api, add, asks, connections } = await given();

    const refused = await add();
    const again = await add();

    // One card asks, however often the program calls while it waits.
    for (const answer of [refused, again]) {
      expect(answer).toMatchObject({ state: "failed", failure: { category: "key-rejected" } });
      expect(answer.key).toContain("Infinitary asks the captain for this server's key");
      expect(answer.give).toBeUndefined();
    }
    const [card, ...others] = h.f.up();
    expect(others).toEqual([]);
    const keep = card && secretKeepFields({ ...card, author: "host" });
    expect(keep?.fields.map((field) => field.name)).toEqual([`${new URL(api.baseUrl).host} key`]);

    await h.f.settings.keep({
      pass: keep?.pass ?? "",
      values: [{ field: keep?.fields[0]?.id ?? "", value: KEY }],
    });
    const kept = await add();

    // The program is told what to hand over by its reference, and the fields pass as they are.
    if (!kept.give) throw new Error(`No hand-over was answered: ${kept.key}`);
    const { secret, ...to } = kept.give;
    await asks.give({ id: "duet.glimmer", reason: "Add the glimmer endpoint", secret, to });
    expect(connections()).toEqual([]);
    expect(api.requests.every((request) => request.authorization === undefined)).toBe(true);
    await h.f.click(SECRET_GIVE_WORDS.allow, h.card());
    await h.ended();

    expect(h.heard.at(-1)?.state).toBe("given");
    expect(connections()).toMatchObject([
      {
        label: "glimmer",
        baseUrl: api.baseUrl,
        keyPresent: true,
        models: [{ id: "operator-model", context: 65536, output: 1024, checked: true }],
      },
    ]);
    expect(JSON.stringify([refused, again, kept])).not.toContain(KEY);
  });

  it("is told the key's file and the missing consent, with no card, when the program may not use Secrets", async () => {
    const { h, add, file } = await given(["secrets"]);

    const refused = await add();

    expect(refused.key).toContain(String(file));
    expect(refused.key).toContain("With the secrets consent as well");
    expect(h.f.up()).toEqual([]);
  });

  it("is told the key's file, with no card, when a hand-over could not carry the connection", async () => {
    const { h, add, file } = await given();

    // One hand-over states one pair of limits for every model it names.
    const refused = await add({
      models: [
        { id: "operator-model", context: 65536, max_output: 1024 },
        { id: "listed-model", context: 131072, max_output: 8192 },
      ],
    });

    expect(refused.key).toContain(String(file));
    expect(refused.give).toBeUndefined();
    expect(h.f.up()).toEqual([]);
  });
});
