/**
 * The fork's own rows of the phone check's owner table (scripts/phone-part-owners.ts), which spreads them in: the
 * parts that own production files only the fork has. They live here so the upstream file carries one line for them
 * (.capabilities/fork-pathway-check.md). A row names its parts outright or every part, since this file reads nothing of
 * that one.
 */
import { PHONE_PARTS } from "./phone-test-plan.ts";

export const FORK_PART_GROUPS: { parts: readonly string[]; files: readonly string[] }[] = [
  // What the fork adds to the workspace every part draws (PhoneWorkspace.swift).
  { parts: PHONE_PARTS.map(({ name }) => name), files: ["ios/Infinitary/InfinitaryApp/fork_PhoneWorkspaceSignals.swift"] },
  // Cursorless hats on the phone (docs/hats.md, "On the iPhone"): every other part's computer keeps them off, so the
  // hats part alone draws them and presses their keys; their Keyboard page is a row on the settings parts' list too.
  { parts: ["hats"], files: [
    "ios/Infinitary/HatsRuntime/hatsEngine.ts",
    "ios/Infinitary/InfinitaryApp/HatsEngine.generated.js",
    "ios/Infinitary/InfinitaryApp/PhoneHatColors.generated.swift",
    "ios/Infinitary/InfinitaryApp/PhoneHats.swift",
    "ios/Infinitary/InfinitaryApp/PhoneHatsBoxes.swift",
    "ios/Infinitary/InfinitaryApp/PhoneHatsKeys.swift",
    "ios/Infinitary/InfinitaryApp/PhoneHatsLayer.swift",
    "ios/Infinitary/InfinitaryApp/PhoneHatsScanner.swift",
    "ios/Infinitary/InfinitaryApp/PhoneHatsWatch.swift",
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneHatsEngine.swift",
    // The computer's Cursorless row as the session reads and saves it; other parts' welcomes read it off and draw nothing.
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/ReadOnlySession+Hats.swift",
  ] },
  { parts: ["hats"], files: ["scripts/generate-phone-hats.ts", "tests/helpers/phoneHats.ts"] },
  // Keep a call going in the background (docs/ios.md, "A call that goes on in the background"): the rule and the
  // switch's row, which the call-away part turns and reads and the call part starts with off.
  { parts: ["call", "call-away"], files: [
    "ios/Infinitary/InfinitaryApp/fork_PhoneBackgroundCallRow.swift",
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneBackgroundCall.swift",
  ] },
  // That part makes calls of its own, so upstream's files of a call reach it beside the call part.
  { parts: ["call-away"], files: [
    "ios/Infinitary/InfinitaryApp/PhoneCallSound.swift",
    "ios/Infinitary/InfinitaryApp/PhoneCallViews.swift",
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneCall.swift",
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/ReadOnlySession+Call.swift",
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneCallSoundKeeper.swift",
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneCallVoice.swift",
    "tests/helpers/phoneCall.ts",
    "tests/helpers/liveVoiceHome.ts",
    "src/core/call/voiceStandIn.ts",
  ] },
  // Link tasks and cards in messages (docs/ios.md, "Task keys and card ids in messages"): the talk-compose part turns the
  // switch and presses a message's keys. The switches' shared row draws the call-away part's switch too, and the talk-tasks
  // part presses its way to the record pin's row in the same list.
  { parts: ["talk-compose"], files: [
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneMessageLinks.swift",
    "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneTaskKeyRule.generated.swift",
    "scripts/fork_generate-phone-links.ts",
  ] },
  { parts: ["call-away", "talk-compose", "talk-tasks"], files: ["ios/Infinitary/InfinitaryApp/fork_PhoneDeviceSwitchRow.swift"] },
  // The call-away and talk-compose parts turn their switches in Settings → Appearance, the call-away part on an iPad by
  // arrows from Theme's tiles.
  { parts: ["call-away", "talk-compose"], files: [
    "ios/Infinitary/InfinitaryApp/PhoneSettingsSheet.swift",
    "ios/Infinitary/InfinitaryApp/PhoneThemeTiles.swift",
  ] },
];
