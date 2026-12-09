import { z } from "zod";

/**
 * Cursorless's hat model, copied from its VS Code extension so a hat means
 * the same in Infinitary as in the editor (cursorless-dev/cursorless at
 * 3c77c47: `packages/app-vscode/src/ide/vscode/hatStyles.types.ts` and the
 * `cursorless.*` settings in its `package.json`).
 *
 * A hat is a colour and a shape drawn over a word. The default shape is a
 * plain block, and its style is named by the colour alone ("blue"); every
 * other shape adds its name ("blue-curve"). A style's penalty is one for its
 * colour and one for its shape, as Cursorless counts a syllable each, and the
 * cheapest styles go to the words nearest where the person is.
 *
 * Cursorless's engine itself is not published to npm, so `./hatsAllocation`
 * (the renderer's side) allocates these styles in this module's order rather
 * than through the engine's own allocator. Its own module holds that seam, so
 * a later part can put the engine behind it without the rest moving.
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
 * Settings → Keyboard's Cursorless group. The switch is Infinitary's own and
 * starts off, so a person who never turns it on runs no hat work at all; the
 * rows under it are VS Code's settings under their own names:
 * `cursorless.showOnStart`, `cursorless.hatEnablement.colors`,
 * `cursorless.hatEnablement.shapes`, `cursorless.hatSizeAdjustment` and
 * `cursorless.hatVerticalOffset`.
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
});
export type HatsSettings = z.infer<typeof hatsSettingsSchema>;

/**
 * VS Code's defaults, kept as they are: five colours on and every extra shape
 * off, so five hats show until a person turns more on in Settings. Their
 * answers for thing names such as "navy" are the user colours, which start
 * off.
 */
export const DEFAULT_HATS: HatsSettings = {
  enabled: false,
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

/** One hat a person can say or type: a colour, a shape, and what it costs to say. */
export interface HatStyle {
  /** Cursorless's style name: the colour alone for the plain shape, else `colour-shape`. */
  name: string;
  color: HatColor;
  shape: HatShape;
  penalty: number;
}

/**
 * The styles the settings leave on, cheapest first and, at equal cost, in
 * Cursorless's own palette order: colours in the order its settings list them,
 * the plain shape before the named ones.
 */
export function enabledHatStyles(settings: HatsSettings): HatStyle[] {
  const styles: HatStyle[] = [];
  for (const color of HAT_COLORS) {
    if (!settings.colors[color]) continue;
    styles.push({
      name: color,
      color,
      shape: HAT_DEFAULT_SHAPE,
      penalty: HAT_COLOR_PENALTY,
    });
    for (const shape of HAT_SHAPES) {
      if (shape === HAT_DEFAULT_SHAPE || !settings.shapes[shape]) continue;
      styles.push({
        name: `${color}-${shape}`,
        color,
        shape,
        penalty: HAT_COLOR_PENALTY + HAT_SHAPE_PENALTY,
      });
    }
  }
  return styles;
}

/**
 * Each hat's keys. A hat is a style over one character of a word, as in
 * Cursorless, where "blue air" is the blue hat over an "a". The keyboard types
 * the colour's letter, then, only for a hat with a shape, the shape's letter
 * held with ⇧, then the character itself.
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

/** The keys that name a style: its colour's letter, then its shape's letter in capitals. */
export function hatStyleKeys(style: HatStyle): string {
  const color = HAT_COLOR_KEYS[style.color];
  return style.shape === HAT_DEFAULT_SHAPE
    ? color
    : color + HAT_SHAPE_KEYS[style.shape].toUpperCase();
}

/**
 * What a hat can be made to do, each reached by holding ⌃ with its letter
 * before the hat's own two keys: the keyboard's way of saying what Cursorless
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

/** The actions that write words, and so work only in a text box (Cursorless's editable editors). */
export const HAT_WRITING_ACTIONS: readonly HatAction[] = ["chuck", "change"];

export function hatWrites(action: HatAction): boolean {
  return HAT_WRITING_ACTIONS.includes(action);
}

/** One character of a word, where it sits, as the overlay measured it. */
export interface HatChar {
  char: string;
  x: number;
  y: number;
}

/** A word that can wear a hat and the first of its characters, whose centres are in window pixels. */
export interface HatAnchor {
  id: string;
  x: number;
  y: number;
  chars: readonly HatChar[];
}

export interface HatAllocation {
  anchor: HatAnchor;
  style: HatStyle;
  /** The character the hat sits over, as typed: compared without case. */
  char: string;
  x: number;
  y: number;
}

/** The most characters of a word that are tried for a hat. */
const HAT_CHARS_TRIED = 6;

/**
 * Gives each word, nearest to `at` first, the cheapest free hat: a style over
 * one of its first characters. A style over a character is used once, so
 * "blue a" names one word, and a word further in a long line may take a dearer
 * style or a later character than a near one. Cursorless weighs the same two
 * costs; this allocator counts one point per style penalty and one per
 * character passed over, with the style first, and leaves a word bare when
 * none of its characters has a free hat.
 */
export function allocateHats(
  anchors: readonly HatAnchor[],
  styles: readonly HatStyle[],
  at: { x: number; y: number },
): HatAllocation[] {
  const byDistance = [...anchors].sort((left, right) => {
    const leftDistance = (left.x - at.x) ** 2 + (left.y - at.y) ** 2;
    const rightDistance = (right.x - at.x) ** 2 + (right.y - at.y) ** 2;
    if (leftDistance !== rightDistance) return leftDistance - rightDistance;
    if (left.y !== right.y) return left.y - right.y;
    if (left.x !== right.x) return left.x - right.x;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
  const used = new Set<string>();
  const allocations: HatAllocation[] = [];
  for (const anchor of byDistance) {
    let best: { style: HatStyle; char: HatChar; cost: number } | undefined;
    anchor.chars.slice(0, HAT_CHARS_TRIED).forEach((char, place) => {
      for (const style of styles) {
        const cost = style.penalty * HAT_CHARS_TRIED + place;
        if (best && cost >= best.cost) break;
        if (used.has(`${style.name}|${char.char.toLowerCase()}`)) continue;
        best = { style, char, cost };
        break;
      }
    });
    if (!best) continue;
    used.add(`${best.style.name}|${best.char.char.toLowerCase()}`);
    allocations.push({
      anchor,
      style: best.style,
      char: best.char.char,
      x: best.char.x,
      y: best.char.y,
    });
  }
  return allocations;
}

/**
 * Where typed hat keys stand: still short of a hat, a hat, or no hat at all.
 * The first key is a colour's letter. A capital that is an enabled shape's
 * letter names the shape; the next key is the character.
 */
export type HatTyped =
  | { kind: "more" }
  | { kind: "none" }
  | { kind: "hat"; allocation: HatAllocation };

export function resolveHatKeys(typed: string, allocations: readonly HatAllocation[]): HatTyped {
  const chars = [...typed];
  if (chars.length === 0) return { kind: "more" };
  const color = HAT_COLORS.find((candidate) => HAT_COLOR_KEYS[candidate] === chars[0]);
  if (!color) return { kind: "none" };
  const ofColor = allocations.filter((allocation) => allocation.style.color === color);
  let rest = chars.slice(1);
  let shape: HatShape = HAT_DEFAULT_SHAPE;
  const shapeOf = HAT_SHAPES.find(
    (candidate) =>
      candidate !== HAT_DEFAULT_SHAPE &&
      rest[0] !== undefined &&
      rest[0] === rest[0].toUpperCase() &&
      HAT_SHAPE_KEYS[candidate] === rest[0].toLowerCase() &&
      ofColor.some((allocation) => allocation.style.shape === candidate),
  );
  if (shapeOf) {
    shape = shapeOf;
    rest = rest.slice(1);
  }
  if (rest.length === 0) return { kind: "more" };
  const char = (rest[0] ?? "").toLowerCase();
  const found = ofColor.find(
    (allocation) => allocation.style.shape === shape && allocation.char.toLowerCase() === char,
  );
  return rest.length === 1 && found ? { kind: "hat", allocation: found } : { kind: "none" };
}

/** A hat's drawn size in pixels for a word of this font size, as the size row asks. */
export function hatSize(fontSizePx: number, sizeAdjustment: number): number {
  return Math.max(6, Math.round((fontSizePx * (100 + sizeAdjustment)) / 100));
}

/** How far above its word a hat sits, as the height row asks (positive is up). */
export function hatLift(fontSizePx: number, verticalOffset: number): number {
  return Math.round((fontSizePx * verticalOffset) / 100);
}

/**
 * The words of a text that can wear a hat, as character ranges: a run of
 * letters, digits and underscores is one token and every other mark is one of
 * its own, which is how Cursorless splits "take air" from "take plus".
 */
export function hatTokens(text: string): Array<{ start: number; end: number }> {
  const tokens: Array<{ start: number; end: number }> = [];
  for (const match of text.matchAll(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu)) {
    const start = match.index ?? 0;
    tokens.push({ start, end: start + match[0].length });
  }
  return tokens;
}

/** The most words one window scan measures, so a long thread never stalls a frame. */
export const HAT_SCAN_LIMIT = 4000;
