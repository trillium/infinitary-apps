import { z } from "zod";
import type { ActionLine } from "./actions";
import type { Appearance } from "./preferences";
import { nextTabFollowsViewValue, windowTitleNamesViewValue } from "./settingValues";

/**
 * The catalog lines for Settings → Keyboard's two switches for voice tools
 * that follow the view (docs/view-follow.md, "The window title" and "Next tab
 * and Previous tab"), each this computer's look, on by default.
 */
export const viewFollowLines = {
  "window-title-names-view": {
    fields: ["windowTitleNamesView"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Window title names the view (Settings, Keyboard), when asked: on (the default) makes this window's title name the view and tab the keyboard is in, such as Infinitary - Conversation - Cards, so a voice tool can choose its commands by the title; off keeps the title Infinitary alone.",
    toRequest: (v, current) => [{ ...(current as Appearance), windowTitleNamesView: v.on }],
    readValue: windowTitleNamesViewValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `window title naming the view ${v.on ? "on" : "off"}`,
  },
  "next-tab-follows-view": {
    fields: ["nextTabFollowsView"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Next tab follows the view (Settings, Keyboard), when asked: on (the default) makes the Next tab and Previous tab commands move between the tabs of the area the keyboard is in, the conversation's Everything and Cards and the Settings tabs, as well as a task's own tabs; off leaves them moving only between a task's tabs.",
    toRequest: (v, current) => [{ ...(current as Appearance), nextTabFollowsView: v.on }],
    readValue: nextTabFollowsViewValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `Next tab following the view ${v.on ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
