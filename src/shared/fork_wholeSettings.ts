import { z } from "zod";
import type { ChannelDeclaration } from "./channels/common";

/**
 * Fork: every setting, served to a paired phone as rows it can draw with no
 * page of its own for each (docs/helper/fork_whole-settings.md). The
 * computer reads the action catalog and the settings outside it, words each
 * one and says how its value is drawn; the phone draws what it is sent and
 * sends back a row's id with the values typed, so a setting added on the
 * computer reaches the phone with no phone update.
 */

/** The desktop's Settings sections, in the desktop's order, less Observe, which is that computer's own. */
export const WHOLE_SETTINGS_SECTIONS = [
  "general",
  "appearance",
  "panels",
  "keyboard",
  "projects",
  "subscriptions",
  "runbooks",
  "usage",
  "automation",
  "integrations",
  "secrets",
  "devices",
  "community",
] as const;
export type WholeSection = (typeof WHOLE_SETTINGS_SECTIONS)[number];

/** How one field of a setting's value is drawn. `lines` is a list of words, one a line. */
export const WHOLE_FIELD_KINDS = ["switch", "pick", "number", "text", "lines"] as const;
export type WholeFieldKind = (typeof WHOLE_FIELD_KINDS)[number];

const scalar = z.union([z.boolean(), z.number(), z.string(), z.null()]);
const fieldValue = z.union([scalar, z.array(z.string().max(2_000)).max(200)]);

export const wholeFieldSchema = z.strictObject({
  /** Where the field sits in the setting's value: `enabled`, `budget.usd`, `args.0`. */
  name: z.string().min(1).max(128),
  title: z.string().max(200),
  kind: z.enum(WHOLE_FIELD_KINDS),
  /** A value the setting refuses to go without. */
  required: z.boolean(),
  /** The word for no value, where the setting takes none as a choice of its own. */
  none: z.string().max(200).optional(),
  options: z
    .array(z.strictObject({ id: z.string().max(256), word: z.string().max(200) }))
    .max(400)
    .optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  whole: z.boolean().optional(),
  /** A switch a phone turns off only: turning it on is an agreement the computer shows. */
  offOnly: z.boolean().optional(),
  /**
   * The value the computer keeps now, null where it keeps none. Left out
   * where the row cannot tell, such as a switch of whichever account is
   * chosen: a phone draws that as no choice made, never as off.
   */
  value: fieldValue.optional(),
});
export type WholeField = z.infer<typeof wholeFieldSchema>;

export const wholeSettingSchema = z.strictObject({
  id: z.string().min(1).max(128),
  section: z.enum(WHOLE_SETTINGS_SECTIONS),
  title: z.string().max(200),
  fields: z.array(wholeFieldSchema).max(24),
  /** A change that ends something or cannot be undone: the computer asks before it runs it (`asks`). */
  danger: z.boolean(),
});
export type WholeSetting = z.infer<typeof wholeSettingSchema>;

export const wholeLeftOutSchema = z.strictObject({
  id: z.string().min(1).max(128),
  section: z.enum(WHOLE_SETTINGS_SECTIONS),
  title: z.string().max(200),
  why: z.string().max(400),
});
export type WholeLeftOut = z.infer<typeof wholeLeftOutSchema>;

export const wholeSettingsSchema = z.strictObject({
  /** Every section in the desktop's order, by the desktop's names: one with no row still heads what is left out of it. */
  sections: z
    .array(z.strictObject({ id: z.enum(WHOLE_SETTINGS_SECTIONS), title: z.string().max(200) }))
    .max(WHOLE_SETTINGS_SECTIONS.length),
  settings: z.array(wholeSettingSchema).max(600),
  leftOut: z.array(wholeLeftOutSchema).max(600),
});
export type WholeSettings = z.infer<typeof wholeSettingsSchema>;

/** One change: a setting's id and its fields' values by name. A field left out is left as it is. */
export const wholeSettingsChangeSchema = z.strictObject({
  id: z.string().min(1).max(128),
  value: z.record(z.string().min(1).max(128), fieldValue),
  language: z.string().max(35).optional(),
  /** The person's yes to the question the computer answered this same change with (`asks`). */
  sure: z.boolean().optional(),
});
export type WholeSettingsChange = z.infer<typeof wholeSettingsChangeSchema>;

/**
 * The setting as the computer keeps it after the change, with what a check
 * found where the change is one; or, with nothing changed, the computer's
 * reason, or the question a change that ends something asks first: what
 * goes and what follows, answered by the same change sent again as `sure`.
 */
export const wholeSettingsChangedSchema = z.union([
  z.strictObject({
    ok: z.literal(true),
    setting: wholeSettingSchema.nullable(),
    found: z.string().max(2_000).optional(),
  }),
  z.strictObject({ ok: z.literal(false), refusal: z.string().max(2_000) }),
  z.strictObject({ ok: z.literal(false), asks: z.string().max(2_000) }),
]);
export type WholeSettingsChanged = z.infer<typeof wholeSettingsChangedSchema>;

export const wholeSettingsChannels = {
  // Every setting as rows, worded in the asker's language where the catalog has it.
  "inf:whole-settings:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([z.strictObject({ language: z.string().max(35).optional() })]),
    response: wholeSettingsSchema,
  },
  // One row's change, run as the captain's own press in the computer's Settings.
  "inf:whole-settings:change": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([wholeSettingsChangeSchema]),
    response: wholeSettingsChangedSchema,
  },
} as const satisfies Record<string, ChannelDeclaration>;

/** A JSON Schema as zod writes one, read loosely: only what a field is drawn from. */
type Shape = {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  anyOf?: Shape[];
  oneOf?: Shape[];
  properties?: Record<string, Shape>;
  required?: string[];
  prefixItems?: Shape[];
  items?: Shape | boolean;
  additionalProperties?: Shape | boolean;
  minimum?: number;
  maximum?: number;
};

/** A field as its value's shape alone says it, before its title, its options' words and its value. */
export type ShapedField = {
  name: string;
  kind: WholeFieldKind;
  required: boolean;
  nullable: boolean;
  /** A choice's own values: words, or numbers such as the window's sizes. */
  options?: (string | number)[];
  min?: number;
  max?: number;
  whole?: boolean;
};

function typesOf(shape: Shape): string[] {
  return shape.type === undefined ? [] : Array.isArray(shape.type) ? shape.type : [shape.type];
}

const isChoice = (one: unknown): one is string | number =>
  typeof one === "string" || typeof one === "number";

/** The choices of a shape that is one of a closed set of words or numbers, or undefined. */
function choicesOf(shape: Shape): (string | number)[] | undefined {
  if (shape.enum?.every(isChoice)) return shape.enum as (string | number)[];
  if (isChoice(shape.const)) return [shape.const];
  const parts = shape.anyOf ?? shape.oneOf;
  if (!parts) return undefined;
  const all: (string | number)[] = [];
  for (const part of parts) {
    const words = choicesOf(part);
    if (!words) return undefined;
    all.push(...words);
  }
  return all.length > 0 ? all : undefined;
}

function shapedLeaf(
  name: string,
  shape: Shape,
  required: boolean,
  nullable: boolean,
): ShapedField | undefined {
  const parts = shape.anyOf ?? shape.oneOf;
  if (parts) {
    const rest = parts.filter(
      (part) => !typesOf(part).includes("null") || typesOf(part).length > 1,
    );
    if (rest.length < parts.length && rest.length === 1 && rest[0])
      return shapedLeaf(name, rest[0], required, true);
    if (rest.length < parts.length && rest.length > 1)
      return shapedLeaf(name, { anyOf: rest }, required, true);
  }
  const types = typesOf(shape);
  const canBeNull = nullable || types.includes("null");
  const choices = choicesOf(shape);
  if (choices) return { name, kind: "pick", required, nullable: canBeNull, options: choices };
  const type = types.find((one) => one !== "null");
  if (type === "boolean") return { name, kind: "switch", required, nullable: canBeNull };
  if (type === "integer" || type === "number")
    return {
      name,
      kind: "number",
      required,
      nullable: canBeNull,
      whole: type === "integer",
      ...(shape.minimum === undefined ? {} : { min: shape.minimum }),
      ...(shape.maximum === undefined ? {} : { max: shape.maximum }),
    };
  if (type === "string") return { name, kind: "text", required, nullable: canBeNull };
  if (
    type === "array" &&
    !shape.prefixItems &&
    typeof shape.items === "object" &&
    typesOf(shape.items).length === 1 &&
    typesOf(shape.items)[0] === "string" &&
    !shape.items.enum
  )
    return { name, kind: "lines", required, nullable: canBeNull };
  return undefined;
}

/**
 * The fields a value's shape is drawn as, or undefined when a part of it is
 * none of a switch, a choice, a number, words or a list of words: a union of
 * objects, a list of objects or a table of anything, which take an editor of
 * their own.
 */
export function shapedFields(schema: unknown): ShapedField[] | undefined {
  const fields: ShapedField[] = [];
  const walk = (shape: Shape, path: string, required: boolean): boolean => {
    const types = typesOf(shape);
    if (types.includes("object") && !shape.anyOf && !shape.oneOf) {
      if (shape.additionalProperties) return false;
      for (const [key, part] of Object.entries(shape.properties ?? {})) {
        const at = path ? `${path}.${key}` : key;
        if (!walk(part, at, required && (shape.required ?? []).includes(key))) return false;
      }
      return true;
    }
    if (types.includes("array") && shape.prefixItems) {
      // A tuple that takes more after its named items has an open end no field stands for.
      if (typeof shape.items === "object") return false;
      return shape.prefixItems.every((part, index) => walk(part, `${path}.${index}`, required));
    }
    const field = shapedLeaf(path, shape, required, false);
    if (!field || !path) return false;
    fields.push(field);
    return true;
  };
  return walk(schema as Shape, "", true) ? fields : undefined;
}

type Tree = { [key: string]: Tree | unknown };

/** A value read at a field's path, or undefined where it holds none. */
export function valueAt(value: unknown, path: string): unknown {
  let at: unknown = value;
  for (const key of path.split(".")) {
    if (at === null || typeof at !== "object") return undefined;
    at = (at as Tree)[key];
  }
  return at;
}

/**
 * A setting's value from its fields' values by path, shaped as its schema is:
 * `{"args.0": "x", "args.1": true}` is `{args: ["x", true]}` where `args` is
 * a tuple. A path the shape does not hold is refused by name.
 */
export function valueFromFields(schema: unknown, flat: Record<string, unknown>): unknown {
  const known = new Set((shapedFields(schema) ?? []).map((field) => field.name));
  for (const path of Object.keys(flat))
    if (!known.has(path)) throw new Error(`This setting has no field ${path}.`);
  const build = (shape: Shape, path: string): unknown => {
    const types = typesOf(shape);
    if (types.includes("object") && !shape.anyOf && !shape.oneOf) {
      const out: Record<string, unknown> = {};
      for (const [key, part] of Object.entries(shape.properties ?? {})) {
        const made = build(part, path ? `${path}.${key}` : key);
        if (made !== undefined) out[key] = made;
      }
      // An object none of whose fields was given is left out, unless the value's own root.
      return path && Object.keys(out).length === 0 ? undefined : out;
    }
    if (types.includes("array") && shape.prefixItems) {
      const items = shape.prefixItems.map((part, index) => build(part, `${path}.${index}`));
      while (items.length > 0 && items.at(-1) === undefined) items.pop();
      return items;
    }
    return Object.hasOwn(flat, path) ? flat[path] : undefined;
  };
  return build(schema as Shape, "");
}
