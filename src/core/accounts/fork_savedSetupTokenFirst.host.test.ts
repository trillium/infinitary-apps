import type { AccountView } from "@shared/accounts";
import type { ComputerSignIns } from "@shared/signIns";
import { describe, expect, it, vi } from "vitest";
import { computerSelectors, computersSaying } from "../../../tests/helpers/accountSelectors";
import { startClaudeAccountCards } from "./claudeAccountCardsHost";

/**
 * The captain's words on the weekly plan, part setup-token-first: when a
 * computer's Claude sign-in is refused or missing and a saved setup token
 * for that account exists, try it first, and raise the once-more card only
 * when every saved token is refused. Real parts: the card rules and the try
 * order over the computers' reports. Stand-ins: the read and place steps,
 * with stand-in tokens.
 */

const NOW = Date.parse("2026-12-03T12:00:00Z");
const MINI = "6f1c2a1e-5b7d-4c55-9a43-1f0e2d3c4b5a";
const STUDIO = "9a2b7c40-1d6e-4f3a-8b52-0c7e4d1a9f68";
const TOKEN = "sk-ant-oat01-stand-in-token-not-real-0123456789";
const CARD = `card-claude-own-folder-alex@${MINI}`;

function claude(id: string, extra: Partial<AccountView>): AccountView {
  return {
    id,
    providerId: "anthropic-claude",
    kind: "subscription_oauth",
    label: id,
    enabled: true,
    connected: true,
    pinned: false,
    createdAt: 1,
    claudeLogin: "own-folder",
    ...extra,
  };
}

const alexOnTerminal = () =>
  claude("alex", { claudeLogin: "terminal", label: "Alex at work", identity: "alex@example.com" });
const tokenRow = (id: string, login: string) =>
  claude(id, { setupToken: true, tokenLogin: { login } } as Partial<AccountView>);

function scenario(
  options: {
    studio?: AccountView[];
    on?: boolean;
    canTry?: (computer: string | null) => boolean;
    place?: "placed" | "refused";
    existingCard?: boolean;
  } = {},
) {
  const said: Record<string, ComputerSignIns> = {
    [MINI]: { providers: [], accounts: [alexOnTerminal()], quota: null },
    [STUDIO]: {
      providers: [],
      accounts: options.studio ?? [tokenRow("studio-token", "alex@example.com")],
      quota: null,
    },
  };
  const up = new Set<string>(options.existingCard ? [CARD] : []);
  const raised: string[] = [];
  const reads: string[] = [];
  const places: string[] = [];
  let tick = () => {};
  startClaudeAccountCards({
    computerIds: () => [MINI, STUDIO],
    computers: () =>
      computersSaying((id) => said[id], {
        now: () => NOW,
        names: { [MINI]: "Mac mini", [STUDIO]: "Mac studio" },
      }),
    selectors: () => computerSelectors((id) => said[id], { now: () => NOW }),
    tasks: { listActive: () => [] },
    boundAccount: () => undefined,
    waitsToRun: () => false,
    servedModel: () => undefined,
    switchAccount: async () => {
      throw new Error("nothing moves by itself here");
    },
    couldNotMove: (_task, _from, error) => {
      throw error;
    },
    cards: {
      raiseHostCard: (card) => {
        up.add(card.id);
        raised.push(card.id);
      },
      withdrawHostCard: (id) => {
        up.delete(id);
      },
    },
    adoptsSetupTokens: () => true,
    mintsSetupTokens: () => true,
    savedSetupTokens: {
      on: () => options.on !== false,
      canTry: options.canTry ?? (() => true),
      read: async (ref) => {
        reads.push(ref.id);
        return TOKEN;
      },
      place: async (key, token) => {
        places.push(`${key}:${token}`);
        if (options.place === "placed") {
          said[MINI] = {
            providers: [],
            accounts: [{ ...alexOnTerminal(), claudeLogin: "own-folder" }],
            quota: null,
          };
          return "placed";
        }
        return "refused";
      },
    },
    ticker: {
      now: () => NOW,
      register: (_name, _cadence, run) => {
        tick = () => run(NOW);
        return () => {};
      },
    },
  });
  return { up, raised, reads, places, tick: () => tick() };
}

describe("a saved setup token before the once-more card, as the host wires it", () => {
  it("places the saved token for the same login and never raises the card once the account moves", async () => {
    const w = scenario({ place: "placed" });
    w.tick();
    await vi.waitFor(() => expect(w.places).toHaveLength(1));
    expect(w.reads).toEqual([`${STUDIO}:studio-token`]);
    w.tick();
    expect(w.raised).toEqual([]);
  });

  it("raises the card only after every saved token for the login is refused", async () => {
    const w = scenario({
      studio: [
        tokenRow("studio-one", "alex@example.com"),
        tokenRow("studio-two", "ALEX@example.com"),
      ],
    });
    w.tick();
    await vi.waitFor(() => expect(w.places).toHaveLength(2));
    w.tick();
    expect(w.raised).toEqual([CARD]);
    expect(w.reads).toEqual([`${STUDIO}:studio-one`, `${STUDIO}:studio-two`]);
  });

  it("does not try a token saved for another login, and raises the card", () => {
    const w = scenario({ studio: [tokenRow("studio-sam", "sam@example.com")] });
    w.tick();
    expect(w.reads).toEqual([]);
    expect(w.raised).toEqual([CARD]);
  });

  it("reads no token and raises the card when that computer cannot take one", () => {
    const w = scenario({ canTry: (computer) => computer !== MINI });
    w.tick();
    expect(w.reads).toEqual([]);
    expect(w.raised).toEqual([CARD]);
  });

  it("raises the card as before when the switch is off", () => {
    const w = scenario({ on: false });
    w.tick();
    expect(w.reads).toEqual([]);
    expect(w.raised).toEqual([CARD]);
  });

  it("takes down a card raised before a restart while a saved token is tried", async () => {
    const w = scenario({ existingCard: true, place: "placed" });
    w.tick();
    expect(w.up.has(CARD)).toBe(false);
    await vi.waitFor(() => expect(w.places).toHaveLength(1));
  });
});
