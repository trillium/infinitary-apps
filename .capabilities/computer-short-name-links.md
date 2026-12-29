# Cards link the person's computers by their short names, on by default with a switch

- Status: kept (compared with upstream release v0.8.20 205dcebba, the commit the fork carries)
- Commits: `342632777` `2febb3742` `92a5c4408` `0e1b6b55e` `315b48ed8`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/renderer/src/cards/computerNames.ts` `src/renderer/src/webView/pageComputers.ts` `src/shared/contract-changes/computer-links.md`

## What

A card's body and thread link one of the person's computers written by its short name and a port, such as `macbook:4380/card-layouts/`, to its plain http address, with no agent writing a link: the window reads the names from the device list and this computer's own names (`computerLinkNames` in src/shared/linkify.ts), hands them to a card frame in the bridge's `computers` message, and links a thread's words with them. Only those names link; any other name, a dotted or joined word, and a phone's name stay words. Main's open gate (`inf:app:open-external`) reads the names again before it opens plain http to one, and a page in a browser opens one in its own browser. Appearance's "Link your computers' addresses in cards" switch (`computerLinks` in the look, the `computer-links` settings row written only while off) is on by default, as the fork ships each feature asked for; off, the window hands the frame no names, a body already shown turns those links back into words, and the gate opens none. The first mate can read and turn it (`computer-links` in src/shared/appearanceActions.ts). The iPhone and iPad read no device list and link no short name.

## Why

The captain asked that an address a card names on their own private network, such as a crewmate's preview at `macbook:4380/card-layouts/`, be a link in the app on its own, with no agent work. The safe opener took only https and this computer's own addresses, so such words stayed plain.

## Where it lives

src/shared/linkify.ts (`COMPUTER_ADDRESS_IN_TEXT`, `computerLinkNames`, `addressesIn`, `isSafeCardHref`), src/shared/openExternal.ts, src/core/openExternal.ts (`isAllowedWindowOpenUrl`, `linkedComputerNames`), src/main/ipc/index.ts, src/shared/plugins/frameLinkScript.ts (`computer`, `opens`, `addressesFound`, and upstream's `unlinkClosed`), src/shared/plugins/frameScript.ts and src/shared/plugins/bridge.ts (the `computers` message), src/renderer/src/plugins/frames (frameController `setComputers`, FrameMount, frameLink), src/renderer/src/cards (computerNames.ts, LinkedText.tsx, PrototypeBody.tsx, RecordCard.tsx), src/renderer/src/webView (pageComputers.ts, webBridge.ts `openInThisBrowser`), the `computer-links` appearance line and settings row (src/shared/preferences.ts, src/core/storage/settingsStore.ts, src/renderer/src/app/appearance.ts, src/renderer/src/settings/AppearanceTab.tsx, the row's place in src/shared/settingsPlaces.ts, src/shared/settingValues.ts, src/core/connection/viewHello.ts), docs/card-authoring.md ("Style"), docs/card-threads.md, docs/saved-data-compatibility.md ("Computer links in cards"), the docs site's cards-and-decisions and settings pages, tests/browser/card-computer-links.test.tsx, tests/browser/card-computer-links-switch.test.tsx and tests/browser/card-address-links.test.ts

## Checked against upstream

Upstream v0.8.20 205dcebba's `isSafeCardHref` and its bridge's `opens` open plain http only to loopback and `.localhost` names, and its bridge links only scheme-anchored addresses, so a short name with a port stays words there. That release also caps the address a link may carry (issue #699): `FRAME_LINK_HREF_MAX` for a card body, through the bridge's `ADDRESS_MAX`, and `OPEN_EXTERNAL_HREF_MAX` for a thread, through `splitCardBodyUrls`'s `max` argument.

## For the merge

Keep. No saved-data migration: the switch is its own `computer-links` row, written only while off, and a named contract change. Keep the row's place in upstream's src/shared/settingsPlaces.ts (Appearance, after `send-opens-conversation`), which tests/settings-place-coverage.test.ts asks of every Settings row. Through a conflict in src/shared/plugins/frameScript.ts or frameLinkScript.ts, keep the `computers` branch of the message handler and its `unlinkClosed` call (upstream's unlink, which the `sites` branch also calls), then re-pin `FRAME_BRIDGE_SHA256` and regenerate the phone card hosts (`node scripts/generate-phone-cards.ts`). Keep upstream's length cap and Private sites ahead of the computer names: `opens` checks `ADDRESS_MAX`, loopback, then its `computer` branch, then a listed private site; `isSafeCardHref(value, privateSites, computers)` and `splitCardBodyUrls(body, max, privateSites, computers)` keep upstream's `max` and private sites list ahead of the names, and `splitCardBodyUrls` holds the address a press opens, `http://` and the words for a short name, to it.
