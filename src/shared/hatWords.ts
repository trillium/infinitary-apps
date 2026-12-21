import {
  HAT_COLOR_KEYS,
  HAT_COLORS,
  HAT_DEFAULT_SHAPE,
  HAT_SHAPE_KEYS,
  HAT_SHAPES,
  type HatAction,
  type HatColor,
  type HatShape,
  type HatsSettings,
} from "./hats";
import * as m from "./i18n/messages.generated";

/** Each hat colour's, shape's and action's name, as Settings and the hat mode legend say them (docs/hats.md). */
export const HAT_COLOR_WORDS: Record<HatColor, () => string> = {
  blue: m.hatsColorBlue,
  green: m.hatsColorGreen,
  red: m.hatsColorRed,
  pink: m.hatsColorPink,
  yellow: m.hatsColorYellow,
  userColor1: m.hatsColorUserColor1,
  userColor2: m.hatsColorUserColor2,
  userColor3: m.hatsColorUserColor3,
  userColor4: m.hatsColorUserColor4,
};

export const HAT_SHAPE_WORDS: Record<Exclude<HatShape, "default">, () => string> = {
  bolt: m.hatsShapeBolt,
  curve: m.hatsShapeCurve,
  fox: m.hatsShapeFox,
  frame: m.hatsShapeFrame,
  play: m.hatsShapePlay,
  wing: m.hatsShapeWing,
  hole: m.hatsShapeHole,
  ex: m.hatsShapeEx,
  crosshairs: m.hatsShapeCrosshairs,
  eye: m.hatsShapeEye,
};

export const HAT_ACTION_WORDS: Record<HatAction, () => string> = {
  take: m.hatsActionTake,
  copy: m.hatsActionCopy,
  bring: m.hatsActionBring,
  point: m.hatsActionPoint,
  follow: m.hatsActionFollow,
  chuck: m.hatsActionChuck,
  change: m.hatsActionChange,
};

/** The legend under hat mode's status line: each colour and shape that is on, by the capital that names it. */
export function hatLegend(settings: HatsSettings): { keys: string; word: string }[] {
  return [
    ...HAT_COLORS.filter((color) => settings.colors[color]).map((color) => ({
      keys: HAT_COLOR_KEYS[color].toUpperCase(),
      word: HAT_COLOR_WORDS[color](),
    })),
    ...HAT_SHAPES.filter(
      (shape): shape is Exclude<HatShape, "default"> =>
        shape !== HAT_DEFAULT_SHAPE && settings.shapes[shape],
    ).map((shape) => ({
      keys: HAT_SHAPE_KEYS[shape].toUpperCase(),
      word: HAT_SHAPE_WORDS[shape](),
    })),
  ];
}
