/**
 * Fork: iPhone parts with no Android check, each with the reason docs/android.md gives. A part listed here is left
 * out of the parity test's counterpart rule; nothing else is exempt. scripts/android-test-plan.ts exports it.
 */
export const IPHONE_PARTS_WITHOUT_ANDROID: readonly { part: string; why: string }[] = [
  {
    part: "screens",
    why: "a program reads the front card of a screen, and docs/screens.md defines a screen as a desktop window or an iPhone or iPad app; the Android app has no screen of that kind yet",
  },
  {
    part: "hats",
    why: "Cursorless hats ship on iPhone and iPad only (docs/hats.md, \"On the iPhone\"); the Android app draws no hats, so it has nothing for the part to check",
  },
  {
    part: "whole-settings",
    why: "All settings ships on iPhone and iPad only (docs/helper/fork_whole-settings.md); the Android app has no such page, so it has nothing for the part to check",
  },
];
