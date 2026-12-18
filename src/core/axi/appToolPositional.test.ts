import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXPORT_CARD_TOOL } from "../pi/cardTool";
import { appToolAxi, parseAppToolParams } from "./appToolCommands";
import { parseAxiArguments } from "./cli";

/**
 * The card command's export verb (docs/card-export.md) is the one bridged verb
 * that names its card id as an argument and resolves its file against the
 * shell's folder, since the host never learns that folder.
 */
const SPEC = {
  name: EXPORT_CARD_TOOL.name,
  description: EXPORT_CARD_TOOL.description,
  parameters: EXPORT_CARD_TOOL.parameters as never,
};

const cli = appToolAxi(
  "infinitary-card-axi",
  [SPEC],
  "9.9.9-test",
  async () => {
    throw new Error("parser-only check");
  },
  "",
);
const verb = cli.commands.export;
if (!verb) throw new Error("The card command has no export verb");

const parse = (argv: string[], cwd = "/work/folder") =>
  parseAppToolParams(
    "infinitary-card-axi",
    "export",
    SPEC,
    parseAxiArguments(argv, verb.flags, verb.flagHelp),
    cwd,
  );

describe("export <card id> --out <file>", () => {
  it("takes the card id as the argument, the file against the shell's folder and that folder as the bound", () => {
    expect(parse(["card-1", "--out", "page.html"])).toEqual({
      card_id: "card-1",
      out: join("/work/folder", "page.html"),
      folder: "/work/folder",
    });
  });

  it("still takes the card id as its own flag", () => {
    expect(parse(["--card-id", "card-1", "--out", "/elsewhere/page.html"])).toEqual({
      card_id: "card-1",
      out: "/elsewhere/page.html",
      folder: "/work/folder",
    });
  });

  it("refuses the id given twice and a second argument", () => {
    expect(() => parse(["card-1", "--card-id", "card-2", "--out", "p.html"])).toThrow(/once/);
    expect(() => parse(["card-1", "card-2", "--out", "p.html"])).toThrow(/one positional argument/);
  });

  it("shows the argument in its usage", () => {
    expect(verb.usage).toContain("<card_id>");
  });
});
