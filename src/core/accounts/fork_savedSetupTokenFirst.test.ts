import { readFileSync, statSync } from "node:fs";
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
  it("writes a stand-in token mode 600 and refuses a value that is not a token without saying it", async () => {
    const folder = scratchDir("saved-setup-token-");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    await expect(placeSavedSetupToken(folder, "alex@example.com", TOKEN)).resolves.toBe("placed");
    const file = join(folder, "alex@example.com.token");
    expect(readFileSync(file, "utf8")).toBe(`${TOKEN}\n`);
    expect(statSync(file).mode & 0o777).toBe(0o600);

    await expect(placeSavedSetupToken(folder, "alex@example.com", "not-a-token")).resolves.toBe(
      "refused",
    );
    await expect(placeSavedSetupToken(folder, "../outside", TOKEN)).resolves.toBe("refused");
    const said = [...warn.mock.calls, ...log.mock.calls].flat().join("\n");
    expect(said).not.toContain(TOKEN);
    expect(said).not.toContain("not-a-token");
  });
});

describe("trying each saved token before the sign-in card", () => {
  function world(tokens: SavedTokenRef[]) {
    const refused = new Set<string>();
    const placed: string[] = [];
    const reads: string[] = [];
    const logs: string[] = [];
    let moved = false;
    const tries = new SavedSetupTokenTries({
      saved: () => tokens,
      read: async (ref) => {
        reads.push(ref.id);
        logs.push(`read ${ref.id}`);
        if (ref.id === "home:bad") return "not-a-token";
        if (ref.id === "home:gone") return undefined;
        return ref.id === "mini:other" ? OTHER : TOKEN;
      },
      place: async (_key, token) => {
        placed.push(token);
        logs.push("placed");
        if (token === OTHER) return "refused";
        moved = true;
        return "placed";
      },
      movedOff: () => moved,
      onDone: () => {},
    });
    return { tries, refused, placed, reads, logs, moved: () => moved };
  }

  it("tries the first saved token and does not try the next once the account has moved", async () => {
    const tokens = [
      { id: "home:ada", computer: null, accountId: "ada" },
      { id: "mini:other", computer: "mini", accountId: "other" },
    ];
    const { tries, placed, reads } = world(tokens);
    expect(tries.next("acct")).toBe("home:ada");
    expect(tries.holdsOff("acct")).toBe(true);
    tries.tryNext("acct", "home:ada");
    await vi.waitFor(() => expect(placed).toEqual([TOKEN]));
    expect(reads).toEqual(["home:ada"]);
    // The account moved, so the card stays down and the other token is not tried.
    expect(tries.holdsOff("acct")).toBe(true);
    tries.tryNext("acct", "mini:other");
    expect(placed).toEqual([TOKEN]);
    tries.episodeEnded("acct");
    expect(tries.holdsOff("acct")).toBe(true);
  });

  it("tries the next saved token when one is refused, and has none left once every one is", async () => {
    const tokens = [
      { id: "home:bad", computer: null, accountId: "bad" },
      { id: "mini:other", computer: "mini", accountId: "other" },
    ];
    const { tries, placed } = world(tokens);
    tries.tryNext("acct", "home:bad");
    await vi.waitFor(() => expect(tries.listing("acct")[0]?.refused).toBe(true));
    expect(placed).toEqual([]);
    expect(tries.next("acct")).toBe("mini:other");
    tries.tryNext("acct", "mini:other");
    await vi.waitFor(() => expect(tries.next("acct")).toBeUndefined());
    expect(placed).toEqual([OTHER]);
    expect(tries.listing("acct").every((token) => token.refused)).toBe(true);
  });

  it("never puts a stand-in token in a log line or an error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const tokens = [
      { id: "home:gone", computer: null, accountId: "gone" },
      { id: "mini:other", computer: "mini", accountId: "other" },
    ];
    const { tries, logs } = world(tokens);
    tries.tryNext("acct", "home:gone");
    await vi.waitFor(() => expect(tries.listing("acct")[0]?.refused).toBe(true));
    tries.tryNext("acct", "mini:other");
    await vi.waitFor(() => expect(tries.listing("acct")[1]?.refused).toBe(true));
    const said = [...logs, ...warn.mock.calls.flat(), ...info.mock.calls.flat()].join("\n");
    expect(said).not.toContain(TOKEN);
    expect(said).not.toContain(OTHER);
    expect(said).not.toContain("not-a-token");
  });
});
