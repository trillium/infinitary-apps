import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { shapedFields, valueAt, valueFromFields, wholeSettingsSchema } from "./fork_wholeSettings";

const shape = (schema: z.ZodType) => z.toJSONSchema(schema, { io: "input" });

describe("a setting's value drawn as fields", () => {
  it("draws a switch, a choice, a number, words and a list of words, each by its place in the value", () => {
    const schema = shape(
      z.strictObject({
        enabled: z.boolean(),
        pick: z.enum(["full", "auto"]),
        strength: z.number().int().min(0).max(100),
        name: z.string().optional(),
        words: z.array(z.string()),
      }),
    );
    expect(shapedFields(schema)).toEqual([
      { name: "enabled", kind: "switch", required: true, nullable: false },
      { name: "pick", kind: "pick", required: true, nullable: false, options: ["full", "auto"] },
      {
        name: "strength",
        kind: "number",
        required: true,
        nullable: false,
        whole: true,
        min: 0,
        max: 100,
      },
      { name: "name", kind: "text", required: false, nullable: false },
      { name: "words", kind: "lines", required: true, nullable: false },
    ]);
  });

  it("names a field inside an object or a list of arguments by its path", () => {
    const schema = shape(
      z.strictObject({
        args: z.tuple([z.enum(["tavily", "brave"]), z.boolean()]),
        speaker: z.strictObject({ source: z.string() }),
      }),
    );
    expect(shapedFields(schema)?.map((field) => [field.name, field.kind])).toEqual([
      ["args.0", "pick"],
      ["args.1", "switch"],
      ["speaker.source", "text"],
    ]);
  });

  it("takes no value as a choice of its own, and numbers as a choice's values", () => {
    const schema = shape(
      z.strictObject({
        accountId: z.string().nullable(),
        size: z.union([z.literal(80), z.literal(100), z.literal(150)]),
      }),
    );
    expect(shapedFields(schema)).toEqual([
      { name: "accountId", kind: "text", required: true, nullable: true },
      { name: "size", kind: "pick", required: true, nullable: false, options: [80, 100, 150] },
    ]);
  });

  it("draws a value with no field as an act", () => {
    expect(shapedFields(shape(z.strictObject({})))).toEqual([]);
    expect(shapedFields(shape(z.strictObject({ args: z.tuple([]) })))).toEqual([]);
  });

  it("draws nothing of a value that takes an editor of its own", () => {
    const union = z.strictObject({
      limit: z.union([
        z.strictObject({ usd: z.number() }),
        z.strictObject({ none: z.literal(true) }),
      ]),
    });
    const table = z.strictObject({ actions: z.record(z.string(), z.boolean()) });
    const rows = z.strictObject({ pins: z.array(z.strictObject({ id: z.string() })) });
    const either = z.union([
      z.strictObject({ on: z.boolean() }),
      z.strictObject({ off: z.boolean() }),
    ]);
    for (const schema of [union, table, rows, either, z.unknown()])
      expect(shapedFields(shape(schema))).toBeUndefined();
  });
});

describe("a setting's value built from its fields", () => {
  const schema = shape(
    z.strictObject({
      args: z.tuple([z.string(), z.strictObject({ grok: z.boolean(), model: z.string() })]),
      note: z.string().optional(),
    }),
  );

  it("puts each field at its path, an argument list as a list", () => {
    expect(
      valueFromFields(schema, { "args.0": "veo", "args.1.grok": true, "args.1.model": "fast" }),
    ).toEqual({ args: ["veo", { grok: true, model: "fast" }] });
  });

  it("leaves out what was not given, so the setting's own check says what is missing", () => {
    expect(valueFromFields(schema, { note: "kept" })).toEqual({ args: [], note: "kept" });
    expect(valueFromFields(shape(z.strictObject({ args: z.tuple([]) })), {})).toEqual({
      args: [],
    });
  });

  it("refuses a field the setting does not have", () => {
    expect(() => valueFromFields(schema, { "args.7": true })).toThrow(
      "This setting has no field args.7.",
    );
    expect(() => valueFromFields(schema, { __proto__: null, constructor: 1 } as never)).toThrow(
      "This setting has no field constructor.",
    );
  });

  it("reads a value back at a field's path", () => {
    expect(valueAt({ speaker: { source: "xai" } }, "speaker.source")).toBe("xai");
    expect(valueAt({ speaker: null }, "speaker.source")).toBeUndefined();
    expect(valueAt({ args: ["a", true] }, "args.1")).toBe(true);
  });
});

describe("the page the iPhone's tests read", () => {
  it("is a page this computer could serve", () => {
    // The Swift package's tests decode this same file (fork_PhoneWholeSettingsTests.swift).
    const page = JSON.parse(
      readFileSync(
        join(
          import.meta.dirname,
          "../../ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/Fixtures/fork_whole-settings.json",
        ),
        "utf8",
      ),
    );
    expect(wholeSettingsSchema.parse(page)).toEqual(page);
  });
});
