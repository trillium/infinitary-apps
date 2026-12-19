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
    expect(name.named(ADDRESS)).toBe(ADDRESS);
    await name.find(ADDRESS);
    expect(name.named(ADDRESS)).toBe("desk:47624");
    expect(asked).toEqual(["100.101.102.103 47624"]);
  });

  it.each<[string, { name?: string; leadsTo?: string[] }]>([
    ["no name is found", {}],
    ["the name leads to another computer", { name: "desk.lan", leadsTo: ["192.168.1.12"] }],
    ["the answer is the number again", { name: "100.101.102.103", leadsTo: ["100.101.102.103"] }],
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

  it("finds a name that came later, when an old answer ran out", async () => {
    const { answers, clock, name } = setup({});
    await name.find(ADDRESS);
    Object.assign(answers, { name: "desk.tail1234.ts.net", leadsTo: ["100.101.102.103"] });
    clock.now += 11 * 60_000;
    expect(name.named(ADDRESS)).toBe(ADDRESS);
    await name.find(ADDRESS);
    expect(name.named(ADDRESS)).toBe("desk:47624");
  });
});
