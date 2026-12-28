import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  placeSavedSetupToken,
  SavedSetupTokenTries,
  type SavedTokenRef,
  savedSetupTokenRefs,
} from "./fork_savedSetupTokenFirst";

/**
 * The captain's words on the weekly plan, part setup-token-first: when a
 * computer's Claude sign-in is refused or missing and a saved setup token
 * for that account exists, try it first, and raise the sign-in card only
 * when every saved token is refused. Never print or log a token. Every
 * token here is a stand-in.
 */

const TOKEN = "sk-ant-oat01-stand-in-token-not-real-0123456789";
const OTHER = "sk-ant-oat01-other-stand-in-token-not-real-9876543210";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("which saved token row is this account's", () => {
  const alex = { identity: "Alex@Example.com", organization: "Alex's Org" };
  const holders = [
    {
      computer: null,
      accounts: [
        {
          id: "home-token",
          enabled: true,
          tokenLogin: "alex@example.com",
          organization: "Alex's Org",
        },
      ],
    },
    {
      computer: "mini",
      accounts: [
        { id: "alex", enabled: true, organization: "Alex's Org" },
        { id: "mini-token", enabled: true, tokenLogin: "ALEX@example.com" },
        { id: "paused", enabled: false, tokenLogin: "alex@example.com" },
        { id: "sam", enabled: true, tokenLogin: "sam@example.com" },
      ],
    },
  ];

  it("names each enabled row that signs in as the same email, and skips a different account", () => {
    expect(savedSetupTokenRefs(alex, holders)).toEqual([
      { id: "home:home-token", computer: null, accountId: "home-token" },
      { id: "mini:mini-token", computer: "mini", accountId: "mini-token" },
    ]);
  });

  it("skips a row whose organization differs when both name one", () => {
    const differed = savedSetupTokenRefs(alex, [
      {
        computer: null,
        accounts: [
          {
            id: "other-org",
            enabled: true,
            tokenLogin: "alex@example.com",
            organization: "Other Org",
          },
        ],
      },
    ]);
    expect(differed).toEqual([]);
  });

  it("matches nothing when the account has no login email", () => {
    expect(savedSetupTokenRefs({ identity: "Alex at work" }, holders)).toEqual([]);
  });
});

describe("placing a saved setup token", () => {
  function place(folder: string, over: Partial<Parameters<typeof placeSavedSetupToken>[0]> = {}) {
    const adopted: boolean[] = [];
    const result = placeSavedSetupToken({
      folder,
      name: "alex@example.com",
      token: TOKEN,
      clientReads: async () => true,
      adopt: async () => {
        adopted.push(existsSync(join(folder, "alex@example.com.token")));
      },
      joined: () => true,
      ...over,
    });
    return { result, adopted };
  }

  it("keeps a stand-in token mode 600 when the adoption joined it to the account", async () => {
    const folder = scratchDir("saved-setup-token-");
    const { result, adopted } = place(folder);
    await expect(result).resolves.toBe("placed");
    const file = join(folder, "alex@example.com.token");
    expect(readFileSync(file, "utf8")).toBe(`${TOKEN}\n`);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(adopted).toEqual([true]);
  });

  it("removes the file it wrote and adopts again when the file did not join the account", async () => {
    const folder = scratchDir("saved-setup-token-");
    const { result, adopted } = place(folder, { joined: () => false });
    await expect(result).resolves.toBe("refused");
    expect(existsSync(join(folder, "alex@example.com.token"))).toBe(false);
    // The second adoption is what drops any row made from the stray file.
    expect(adopted).toEqual([true, false]);
  });

  it("never replaces a file of that name the person already has", async () => {
    const folder = scratchDir("saved-setup-token-");
    const file = join(folder, "alex@example.com.token");
    writeFileSync(file, `${OTHER}\n`);
    const { result, adopted } = place(folder);
    await expect(result).resolves.toBe("refused");
    expect(readFileSync(file, "utf8")).toBe(`${OTHER}\n`);
    expect(adopted).toEqual([]);
  });

  it("writes nothing when the client cannot read a setup token, the value is not a token or the name is a path", async () => {
    const folder = scratchDir("saved-setup-token-");
    await expect(place(folder, { clientReads: async () => false }).result).resolves.toBe("refused");
    await expect(place(folder, { token: "not-a-token" }).result).resolves.toBe("refused");
    await expect(place(folder, { name: "../outside" }).result).resolves.toBe("refused");
    expect(existsSync(join(folder, "alex@example.com.token"))).toBe(false);
  });

  it("drops an adoption error that carries the token, and says nothing of it", async () => {
    const folder = scratchDir("saved-setup-token-");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = place(folder, {
      adopt: async () => {
        throw new Error(`could not read ${TOKEN}`);
      },
    });
    await expect(result).resolves.toBe("refused");
    expect(existsSync(join(folder, "alex@example.com.token"))).toBe(false);
    const said = [...warn.mock.calls, ...error.mock.calls].flat().join("\n");
    expect(said).not.toContain(TOKEN);
  });
});

describe("trying each saved token before the sign-in card", () => {
  function world(
    tokens: SavedTokenRef[],
    place: (token: string) => Promise<"placed" | "refused"> = async () => "placed",
  ) {
    const placed: string[] = [];
    const reads: string[] = [];
    const tries = new SavedSetupTokenTries({
      saved: () => tokens,
      read: async (ref) => {
        reads.push(ref.id);
        if (ref.id === "home:bad") return "not-a-token";
        if (ref.id === "home:gone") return undefined;
        return ref.id === "mini:other" ? OTHER : TOKEN;
      },
      place: async (_key, token) => {
        placed.push(token);
        return place(token);
      },
      onDone: () => {},
    });
    return { tries, placed, reads };
  }
  const refused = async () => "refused" as const;

  it("holds the card off through each token in order and lets it up once every one has been tried", async () => {
    const { tries, placed } = world(
      [
        { id: "home:ada", computer: null, accountId: "ada" },
        { id: "mini:other", computer: "mini", accountId: "other" },
      ],
      refused,
    );
    expect(tries.holdsOff("acct")).toBe(true);
    expect(tries.next("acct")).toBe("home:ada");
    tries.tryNext("acct", "home:ada");
    await vi.waitFor(() => expect(tries.next("acct")).toBe("mini:other"));
    tries.tryNext("acct", "mini:other");
    await vi.waitFor(() => expect(tries.holdsOff("acct")).toBe(false));
    expect(placed).toEqual([TOKEN, OTHER]);
  });

  it("does not try a token twice in one episode, and tries again after the episode ends", async () => {
    const { tries, placed } = world(
      [{ id: "home:ada", computer: null, accountId: "ada" }],
      refused,
    );
    tries.tryNext("acct", "home:ada");
    await vi.waitFor(() => expect(tries.holdsOff("acct")).toBe(false));
    tries.tryNext("acct", "home:ada");
    expect(placed).toEqual([TOKEN]);
    tries.episodeEnded("acct");
    expect(tries.next("acct")).toBe("home:ada");
  });

  it("counts a value that is not a token, or no value, as a refusal without placing anything", async () => {
    const { tries, placed } = world([
      { id: "home:bad", computer: null, accountId: "bad" },
      { id: "home:gone", computer: null, accountId: "gone" },
    ]);
    tries.tryNext("acct", "home:bad");
    await vi.waitFor(() => expect(tries.next("acct")).toBe("home:gone"));
    tries.tryNext("acct", "home:gone");
    await vi.waitFor(() => expect(tries.holdsOff("acct")).toBe(false));
    expect(placed).toEqual([]);
  });

  it("never puts a token in a log line when the place step throws it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { tries } = world(
      [{ id: "home:ada", computer: null, accountId: "ada" }],
      async (token) => {
        throw new Error(`write failed for ${token}`);
      },
    );
    tries.tryNext("acct", "home:ada");
    await vi.waitFor(() => expect(tries.holdsOff("acct")).toBe(false));
    const said = [...warn.mock.calls, ...error.mock.calls].flat().join("\n");
    expect(said).not.toContain(TOKEN);
  });
});
