import { describe, expect, it } from "vitest";
import { type MoveRow, moveSignInOn } from "./fork_moveSignIn";

/** A saved setup token moves from one paired computer to another; nothing answers its value. */

const TOKEN = "fake-token-value";
const row = (id: string, extra: Partial<MoveRow> = {}): MoveRow => ({
  id,
  enabled: true,
  identity: "one@example.com",
  ...extra,
});

function fleet(place: "placed" | "refused" = "placed", canTry = true) {
  const sent: { key: string; token: string }[] = [];
  const read: string[] = [];
  const move = moveSignInOn({
    computers: () => [
      { id: null, names: ["this-mac"] },
      { id: "d1", names: ["mini", "d1"] },
    ],
    accounts: (computer) =>
      computer === null ? [row("home-row", { tokenLogin: "one@example.com" })] : [row("there")],
    canTry: () => canTry,
    read: async (ref) => {
      read.push(ref.accountId);
      return TOKEN;
    },
    place: async (key, token) => {
      sent.push({ key, token });
      return place;
    },
    keyOn: (computer, account) => `${computer}/${account}`,
  });
  return { move, sent, read };
}

describe("moving a saved sign-in", () => {
  it("places the token one computer keeps on the named one, and answers no value", async () => {
    const { move, sent } = fleet();
    const answer = await move("One@example.com", "mini");
    expect(sent).toEqual([{ key: "d1/there", token: TOKEN }]);
    expect(JSON.stringify(answer)).toBe('{"moved":true}');
  });

  it("reads nothing for a computer, account or login it cannot serve", async () => {
    for (const [login, to, canTry] of [
      ["one@example.com", "elsewhere", true],
      ["two@example.com", "mini", true],
      ["one@example.com", "mini", false],
      ["one@example.com", "this-mac", true],
    ] as const) {
      const { move, read, sent } = fleet("placed", canTry);
      expect((await move(login, to)).moved, `${login} ${to}`).toBe(false);
      expect([...read, ...sent]).toEqual([]);
    }
  });

  it("says a refused token was not moved, without its value", async () => {
    const { move } = fleet("refused");
    const answer = await move("one@example.com", "mini");
    expect(answer.moved).toBe(false);
    expect(JSON.stringify(answer)).not.toContain(TOKEN);
  });
});
