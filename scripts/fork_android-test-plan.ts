/**
 * iPhone parts with no Android check, each with the reason docs/android.md gives. A part listed here is left out of
 * the parity test's counterpart rule; nothing else is exempt.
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
    part: "push-own",
    why: "the computer itself pushes only to the fork's own iPhone and iPad builds (docs/phone-push.md, \"The fork's own iPhone builds\"); an Android phone's pushes stay with Infinitary's relay, which the push part checks",
  },
];
