import { z } from "zod";

/**
 * Cursorless's hat model, copied from its VS Code extension so a hat means
 * the same in Infinitary as in the editor (cursorless-dev/cursorless at
 * 3c77c47: `packages/app-vscode/src/ide/vscode/hatStyles.types.ts` and the
 * `cursorless.*` settings in its `package.json`).
 *
 * The renderer places hats with Cursorless's own allocator (vendored in
 * `src/renderer/src/cursorless`), which takes the style map built here. A hat
 * is a colour and a shape drawn over one character of a word. The default
 * colour is grey, always on at penalty 0, and the default shape is a plain
 * block, so the cheapest hat is a plain grey one. Every other colour and shape
 * adds its own penalty, and the cheapest styles go to the words nearest the
 * person.
 */

export const HAT_COLORS = [
  "blue",
  "green",
  "red",
  "pink",
  "yellow",
  "userColor1",
  "userColor2",
  "userColor3",
  "userColor4",
] as const;
export type HatColor = (typeof HAT_COLORS)[number];

/** The plain shape a hat has with no shape said: Cursorless's "default". */
export const HAT_DEFAULT_SHAPE = "default";
export const HAT_SHAPES = [
  HAT_DEFAULT_SHAPE,
  "bolt",
  "curve",
  "fox",
  "frame",
  "play",
  "wing",
  "hole",
  "ex",
  "crosshairs",
  "eye",
] as const;
export type HatShape = (typeof HAT_SHAPES)[number];

/** One syllable for a colour, one for a shape, as Cursorless penalizes them. */
export const HAT_COLOR_PENALTY = 1;
export const HAT_SHAPE_PENALTY = 1;

const colorSwitches = z.object({
  blue: z.boolean(),
  green: z.boolean(),
  red: z.boolean(),
  pink: z.boolean(),
  yellow: z.boolean(),
  userColor1: z.boolean(),
  userColor2: z.boolean(),
  userColor3: z.boolean(),
  userColor4: z.boolean(),
});

const shapeSwitches = z.object({
  bolt: z.boolean(),
  curve: z.boolean(),
  fox: z.boolean(),
  frame: z.boolean(),
  play: z.boolean(),
  wing: z.boolean(),
  hole: z.boolean(),
  ex: z.boolean(),
  crosshairs: z.boolean(),
  eye: z.boolean(),
});

/**
 * VS Code's `cursorless.experimental.hatStability`: how readily a word gives
 * its hat up for a better one as the cursor moves and the view changes.
 * Greedy gives the words nearest the cursor the best hats every time, balanced
 * keeps a hat unless a much better one is free, and stable keeps every hat it can.
 */
export const HAT_STABILITY_CHOICES = ["greedy", "balanced", "stable"] as const;
export type HatStabilityChoice = (typeof HAT_STABILITY_CHOICES)[number];

/** Greedy, which differs from VS Code's own default of balanced: hats follow the cursor. */
export const DEFAULT_HAT_STABILITY: HatStabilityChoice = "greedy";

/**
 * What a box with no hint (placeholder) shows so one hat can name it
 * (docs/hats.md, "Empty boxes"): its accessible name, dim inside the box, or a
 * one-letter tag at its left edge, or nothing, which leaves it with no hat.
 */
export const NO_HINT_BOX_ANSWERS = ["name", "tag", "bare"] as const;
export type NoHintBox = (typeof NO_HINT_BOX_ANSWERS)[number];
export const DEFAULT_NO_HINT_BOX: NoHintBox = "name";

/**
 * Where a spoken "bring" or "chuck" and a hat mode write may reach: only the
 * message, note and card boxes, or every text box but a secret one.
 */
export const HAT_WRITES_ANSWERS = ["message-boxes", "every-box"] as const;
export type HatWrites = (typeof HAT_WRITES_ANSWERS)[number];
export const DEFAULT_HAT_WRITES: HatWrites = "every-box";

/**
 * Settings → Keyboard's Cursorless group. The switch is Infinitary's own and
 * starts on; a person who turns it off runs no hat work at all, and the
 * rows under it are VS Code's settings under their own names, besides
 * `emptyBoxes`, `noHintBox` and `hatWrites`, which are Infinitary's own:
 * `cursorless.showOnStart`, `cursorless.hatEnablement.colors`,
 * `cursorless.hatEnablement.shapes`, `cursorless.hatSizeAdjustment`,
 * `cursorless.hatVerticalOffset` and `cursorless.experimental.hatStability`.
 */
export const hatsSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  showOnStart: z.boolean(),
  colors: colorSwitches,
  shapes: shapeSwitches,
  /** Percent added to a hat's size; VS Code's own span is wider than anyone needs. */
  sizeAdjustment: z.number().int().min(-90).max(300),
  /** Percent of the font size the hat moves up; positive is up, as in VS Code. */
  verticalOffset: z.number().int().min(-100).max(100),
  /** Absent is `DEFAULT_HAT_STABILITY`; saved apart from the rest of the row (`settingsStore.ts`). */
  stability: z.enum(HAT_STABILITY_CHOICES).optional(),
  /**
   * Whether an empty text box wears a hat; absent is on. It, `noHintBox` and
   * `hatWrites` are saved apart from the rest of the row, as `stability` is.
   */
  emptyBoxes: z.boolean().optional(),
  /** What a box with no hint shows; absent is `DEFAULT_NO_HINT_BOX`. */
  noHintBox: z.enum(NO_HINT_BOX_ANSWERS).optional(),
  /** Where a spoken bring, chuck or change may write; absent is `DEFAULT_HAT_WRITES`. */
  hatWrites: z.enum(HAT_WRITES_ANSWERS).optional(),
});
export type HatsSettings = z.infer<typeof hatsSettingsSchema>;

/**
 * VS Code's defaults, kept as they are: five colours on and every extra shape
 * off, so grey and five colours show until a person turns more on in Settings. Their
 * answers for thing names such as "navy" are the user colours, which start
 * off. The switch itself starts on in every home; a person turns it off in Settings.
 */
export const DEFAULT_HATS: HatsSettings = {
  enabled: true,
  showOnStart: true,
  colors: {
    blue: true,
    green: true,
    red: true,
    pink: true,
    yellow: true,
    userColor1: false,
    userColor2: false,
    userColor3: false,
    userColor4: false,
  },
  shapes: {
    bolt: false,
    curve: false,
    fox: false,
    frame: false,
    play: false,
    wing: false,
    hole: false,
    ex: false,
    crosshairs: false,
    eye: false,
  },
  sizeAdjustment: 0,
  verticalOffset: 0,
};

/** Cursorless's default colour: the grey hat, always on, with no penalty. */
export const HAT_GREY = "default";

/**
 * VS Code's hat style map: the grey default and every enabled colour with the
 * plain shape, then each of those with every enabled shape. The key is
 * Cursorless's style name: the colour, then `-shape` for a shaped one.
 */
export function hatStyleMap(settings: HatsSettings): Record<string, { penalty: number }> {
  const colors = [HAT_GREY, ...HAT_COLORS.filter((color) => settings.colors[color])];
  const shapes = HAT_SHAPES.filter(
    (shape) => shape !== HAT_DEFAULT_SHAPE && settings.shapes[shape],
  );
  const penaltyOf = (color: string) => (color === HAT_GREY ? 0 : HAT_COLOR_PENALTY);
  const map: Record<string, { penalty: number }> = {};
  for (const color of colors) map[color] = { penalty: penaltyOf(color) };
  for (const color of colors)
    for (const shape of shapes)
      map[`${color}-${shape}`] = { penalty: penaltyOf(color) + HAT_SHAPE_PENALTY };
  return map;
}

/** What a box's hat is named by: its hint, or its name or tag under the answer to `noHintBox`. */
export type EmptyBoxKind = "hint" | "name" | "tag";

/** How a scan reads an empty text box: named by the answer to `noHintBox`, or `off`, which reads none. */
export type EmptyBoxMode = NoHintBox | "off";

export function emptyBoxMode(settings: HatsSettings): EmptyBoxMode {
  return settings.emptyBoxes === false ? "off" : (settings.noHintBox ?? DEFAULT_NO_HINT_BOX);
}

/** The characters of a secret text box's autocomplete that make it secret (`frameHatsScript.ts` keeps the same words). */
export const SECRET_AUTOCOMPLETE = /(password|one-time-code|cc-number|cc-csc)/;

/** A style name taken apart; a name that is no style gives null. */
export function parseHatStyle(
  name: string,
): { color: HatColor | "default"; shape: HatShape } | null {
  const [color, shape = HAT_DEFAULT_SHAPE, ...extra] = name.split("-");
  const colorKnown = color === HAT_GREY || HAT_COLORS.some((known) => known === color);
  const shapeKnown = HAT_SHAPES.some((known) => known === shape);
  if (!colorKnown || !shapeKnown || extra.length > 0) return null;
  return { color: color as HatColor | "default", shape: shape as HatShape };
}

/**
 * Each hat's keys, typed in Cursorless's order: ⇧ with the colour's letter,
 * then ⇧ with the shape's letter, then the character itself. A grey plain hat
 * is just its character. The colour and shape letters never overlap, so each
 * is told from the other by its table alone.
 */
export const HAT_COLOR_KEYS: Record<HatColor, string> = {
  blue: "b",
  green: "g",
  red: "r",
  pink: "k",
  yellow: "y",
  userColor1: "n",
  userColor2: "a",
  userColor3: "u",
  userColor4: "v",
};

export const HAT_SHAPE_KEYS: Record<Exclude<HatShape, "default">, string> = {
  bolt: "o",
  curve: "c",
  fox: "f",
  frame: "m",
  play: "p",
  wing: "w",
  hole: "h",
  ex: "x",
  crosshairs: "s",
  eye: "e",
};

/** The capitals that name a style, then the character: `BF` is blue fox. */
export function hatStyleKeys(name: string): string {
  const style = parseHatStyle(name);
  if (!style) return "";
  const color = style.color === HAT_GREY ? "" : HAT_COLOR_KEYS[style.color].toUpperCase();
  const shape = style.shape === HAT_DEFAULT_SHAPE ? "" : HAT_SHAPE_KEYS[style.shape].toUpperCase();
  return color + shape;
}

/**
 * What a hat can be made to do, each reached by holding ⌃ with its letter
 * before the hat's own keys: the keyboard's way of saying what Cursorless
 * hears as a spoken action before the hat.
 */
export const HAT_ACTIONS = ["take", "copy", "bring", "point", "follow", "chuck", "change"] as const;
export type HatAction = (typeof HAT_ACTIONS)[number];

export const HAT_ACTION_KEYS: Record<HatAction, string> = {
  take: "",
  copy: "c",
  bring: "b",
  point: "p",
  follow: "o",
  chuck: "x",
  change: "g",
};

/** The actions that write words, which `hatWrites` says which boxes they may write. */
export const HAT_WRITING_ACTIONS: readonly HatAction[] = ["chuck", "change"];

export function hatWrites(action: HatAction): boolean {
  return HAT_WRITING_ACTIONS.includes(action);
}

/** A hat as the keys see it: its style name and the character it sits over. */
export interface NamedHat {
  style: string;
  grapheme: string;
}

/**
 * Where typed hat keys stand: still short of a hat, a hat, or no hat at all.
 * Capitals are style letters and anything else is the character, which ends
 * the keys.
 */
export type HatTyped<Hat extends NamedHat> =
  | { kind: "more" }
  | { kind: "none" }
  | { kind: "hat"; hat: Hat };

export function resolveHatKeys<Hat extends NamedHat>(
  typed: string,
  hats: readonly Hat[],
): HatTyped<Hat> {
  const chars = [...typed];
  let color: string = HAT_GREY;
  let shape: string = HAT_DEFAULT_SHAPE;
  let at = 0;
  const first = chars[at];
  const colorName = HAT_COLORS.find((name) => HAT_COLOR_KEYS[name].toUpperCase() === first);
  if (colorName) {
    color = colorName;
    at += 1;
  }
  const second = chars[at];
  const shapeName = HAT_SHAPES.find(
    (name) => name !== HAT_DEFAULT_SHAPE && HAT_SHAPE_KEYS[name].toUpperCase() === second,
  );
  if (shapeName) {
    shape = shapeName;
    at += 1;
  }
  const char = chars[at];
  if (char === undefined) return { kind: "more" };
  if (chars.length > at + 1 || char !== char.toLowerCase()) return { kind: "none" };
  const name = shape === HAT_DEFAULT_SHAPE ? color : `${color}-${shape}`;
  const found = hats.find((hat) => hat.style === name && hat.grapheme === char);
  return found ? { kind: "hat", hat: found } : { kind: "none" };
}

/** The mark the overlay puts on the window's root while it spaces the lines for hats, holding the line height it spaces them to (docs/hats.md, "Line height for hats"). */
export const HATS_LINE_HEIGHT_MARK = "data-hats-line-height";

/** A hat's size before the size row: this share of its word's font size. */
export const HAT_FONT_SHARE = 0.45;

/**
 * The space, in ems, left between a hat and the text of the line above. The
 * overlay rounds a hat's size and its lift to whole pixels, together up to a
 * pixel more than the ems ask, and a pixel is 0.09 em of the window's smallest
 * text (`--text-xs`, 11 px).
 */
const HAT_LINE_GAP = 0.1;

/**
 * The line height, as a multiple of the font size, that leaves room for a hat
 * above each line (docs/hats.md, "Line height for hats"). `contentShare` is
 * the height of the text's own box in ems, the font's ascent and descent; a
 * hat sits on that box's top edge, its size and lift above it, so the lines'
 * leading must hold the whole hat for it to clear the box of the line above.
 * A hat shrunk by the size row keeps the room of a hat at its usual size, so
 * the window's lines never draw closer than their own spacing.
 */
export function hatLineHeight(
  contentShare: number,
  settings: Pick<HatsSettings, "sizeAdjustment" | "verticalOffset">,
): number {
  const size = (HAT_FONT_SHARE * Math.max(100, 100 + settings.sizeAdjustment)) / 100;
  const lift = Math.max(0, settings.verticalOffset) / 100;
  return contentShare + size + lift + HAT_LINE_GAP;
}

/** A hat's drawn size in pixels for a word of this font size, as the size row asks. */
export function hatSize(fontSizePx: number, sizeAdjustment: number): number {
  return Math.max(2, Math.round((fontSizePx * (100 + sizeAdjustment)) / 100));
}

/** How far above its word a hat sits, as the height row asks (positive is up). */
export function hatLift(fontSizePx: number, verticalOffset: number): number {
  return Math.round((fontSizePx * verticalOffset) / 100);
}

/**
 * The most lines of text that show in the window which one scan keeps. A line
 * out of view is skipped before it is measured, so a long thread costs its
 * text nodes' boxes only; a window showing more lines than this leaves the
 * later ones bare.
 */
export const HAT_SCAN_LIMIT = 4000;

/** What a press means in hat mode (docs/hats.md, "Hat mode"). */
export type HatKey = { kind: "action"; letter: string } | { kind: "char"; char: string };

/**
 * The key a press is in hat mode, on any layout: ⌃ with a letter names an
 * action, anything else typed names a hat's character. A letter that is not
 * Latin falls back to the physical key's, as `letterOf` in `keyboard.ts` does,
 * and a symbol typed with Option or AltGr is the character the press typed.
 */
export function hatKeyOf(press: {
  key: string;
  code: string;
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}): HatKey | null {
  if (press.meta) return null;
  const latin = /^[A-Za-z]$/.test(press.key);
  const physical = /^Key([A-Z])$/.exec(press.code)?.[1]?.toLowerCase();
  const letter = latin ? press.key.toLowerCase() : physical;
  if (press.ctrl && !press.alt) return letter ? { kind: "action", letter } : null;
  if ([...press.key].length !== 1) return null;
  if (latin) return press.alt ? null : { kind: "char", char: press.key };
  if (/\p{L}/u.test(press.key) && !press.alt)
    return physical
      ? { kind: "char", char: press.shift ? physical.toUpperCase() : physical }
      : null;
  return { kind: "char", char: press.key };
}

/** Hat mode as the keys left it: the action they chose and the hat keys typed so far. */
export type HatTaking = { action: HatAction; typed: string };

/** What one press does in hat mode (docs/hats.md, "Hat mode"). */
export type HatModeStep<Hat extends NamedHat> =
  | { kind: "leave" }
  | { kind: "wait"; taking: HatTaking }
  | { kind: "none"; keys: string; taking: HatTaking }
  | { kind: "hat"; hat: Hat; action: HatAction }
  | { kind: "ignore" };

/**
 * One press in hat mode, on any screen: Escape leaves, Backspace takes back a
 * key, ⌃ with an action's letter before any hat key chooses the action, and
 * the hat keys name a hat, wait for more, or name none and start again.
 */
export function hatModeStep<Hat extends NamedHat>(
  taking: HatTaking,
  press: Parameters<typeof hatKeyOf>[0],
  hats: readonly Hat[],
): HatModeStep<Hat> {
  if (press.key === "Escape") return { kind: "leave" };
  if (press.key === "Backspace")
    return { kind: "wait", taking: { ...taking, typed: [...taking.typed].slice(0, -1).join("") } };
  const key = hatKeyOf(press);
  if (!key) return { kind: "ignore" };
  if (key.kind === "action") {
    const action = HAT_ACTIONS.find(
      (named) => HAT_ACTION_KEYS[named] !== "" && HAT_ACTION_KEYS[named] === key.letter,
    );
    return action && taking.typed === ""
      ? { kind: "wait", taking: { action, typed: "" } }
      : { kind: "ignore" };
  }
  const typed = taking.typed + key.char;
  const found = resolveHatKeys(typed, hats);
  if (found.kind === "more") return { kind: "wait", taking: { ...taking, typed } };
  if (found.kind === "none") return { kind: "none", keys: typed, taking: { ...taking, typed: "" } };
  return { kind: "hat", hat: found.hat, action: taking.action };
}
