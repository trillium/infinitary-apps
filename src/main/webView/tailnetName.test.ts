import { describe, expect, it } from "vitest";
import { TailnetName } from "./tailnetName";

// Intent: the captain opens the log by its short name (desk:47624/log), and a browser keeps its
// link per origin, so the address handed to it carries that name once it is known to lead back here.
const ADDRESS = "100.101.102.103:47624";

function setup(answers: { name?: string; leadsTo?: readonly string[] }) {
  const clock = { now: 0 };
  const asked: string[] = [];
  const name = new TailnetName({
    nameOf: async (ip, port) => {
      asked.push(`${ip} ${port}`);
      if (answers.name === undefined) throw new Error("ENOTFOUND");
      return answers.name;
    },
    addressesOf: async () => answers.leadsTo ?? [],
    now: () => clock.now,
  });
  return { answers, asked, clock, name };
}

describe("TailnetName", () => {
  it("names the address by its short name once the lookup answers, and asks once meanwhile", async () => {
    const { asked, name } = setup({
      name: "Desk.tail1234.ts.net",
      leadsTo: ["fd7a:115c:a1e0::1", "100.101.102.103"],
    });
    expect(name.named(ADDRESS)).toBe(ADDRESS);
    expect(asked).toEqual(["100.101.102.103 47624"]);
    expect(name.named(ADDRESS)).toBe(ADDRESS);
    await name.find(ADDRESS);
    expect(name.named(ADDRESS)).toBe("desk:47624");
    expect(asked).toHaveLength(1);
  });

  it.each<[string, { name?: string; leadsTo?: string[] }]>([
    ["the lookup fails", {}],
    ["the name leads to another computer", { name: "desk.lan", leadsTo: ["192.168.1.12"] }],
    [
      "the resolver answers the number again",
      { name: "100.101.102.103", leadsTo: ["100.101.102.103"] },
    ],
  ])("keeps the numbers when %s", async (_why, answers) => {
    const { name } = setup(answers);
    await name.find(ADDRESS);
    expect(name.named(ADDRESS)).toBe(ADDRESS);
  });

  it("asks nothing about an address off the tailnet", async () => {
    const { asked, name } = setup({ name: "localhost", leadsTo: ["127.0.0.1"] });
    await name.find("127.0.0.1:47624");
    expect(name.named("127.0.0.1:47624")).toBe("127.0.0.1:47624");
    expect(asked).toEqual([]);
  });

  it("looks again at the next ask after a lookup with no answer", async () => {
    const { answers, asked, name } = setup({});
    await name.find(ADDRESS);
    Object.assign(answers, { name: "desk.tail1234.ts.net", leadsTo: ["100.101.102.103"] });
    expect(name.named(ADDRESS)).toBe(ADDRESS);
    expect(asked).toHaveLength(2);
    await name.find(ADDRESS);
    expect(name.named(ADDRESS)).toBe("desk:47624");
  });

  // A device opened again replaces its link, so numbers handed out after one bad lookup would end the link at the short name.
  it.each([
    ["fails", undefined],
    ["answers the number", "100.101.102.103"],
  ])(
    "keeps the name it has when a later lookup %s, and takes a new one once found",
    async (_how, answer) => {
      const { answers, asked, clock, name } = setup({
        name: "desk.tail1234.ts.net",
        leadsTo: ["100.101.102.103"],
      });
      await name.find(ADDRESS);
      answers.name = answer;
      clock.now += 11 * 60_000;
      expect(name.named(ADDRESS)).toBe("desk:47624");
      expect(asked).toHaveLength(2);
      await name.find(ADDRESS);
      answers.name = "studio.tail1234.ts.net";
      expect(name.named(ADDRESS)).toBe("desk:47624");
      expect(asked).toHaveLength(3);
      await name.find(ADDRESS);
      expect(name.named(ADDRESS)).toBe("studio:47624");
    },
  );
});
