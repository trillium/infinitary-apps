# A VS Code style mini-map on every wide card

- Status: kept (compared with upstream release v0.8.20 205dcebba and upstream main a5f3b9c006; upstream draws no mini-map)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/renderer/src/cards/CardMiniMap.tsx` `src/renderer/src/cards/cardMiniMapRead.ts` `src/renderer/src/design/cards/cardMiniMapSlot.tsx` `src/shared/plugins/frameMapScript.ts` `src/shared/plugins/frameMapSketch.ts` `tests/browser/card-mini-map.test.tsx`

## What

A card whose body is at least 700 px wide (a Wide card, the size a card opens at unless the host makes a short plain note regular, the conversation, which opens at 720 px, a Full card and every maximized card) draws a small copy of its whole body at the body's end (its right, left to right), 112 px wide and pinned beside the body's scroller as it scrolls, the way VS Code draws its mini-map beside the editor. A box over it marks the part in view; a press brings that part into view, a drag scrolls along and the wheel scrolls the body. The body's headings and folded sections stand on it as names that scroll the body to their section, one Tab stop that the arrows move through. Each card frame's bridge answers the window's `map-read` with a sketch of what its page draws (`map-sketch`) and says `map-moved` after it changes; the window adds its own rows in the body. Appearance's "Show a mini-map on wide cards" (`cardMiniMap` in the look, the `card-mini-map` settings row written only while off) is on by default; off gives the body its width back. The first mate can read and turn it (`card-mini-map` in src/shared/cardMiniMapActions.ts).

## Why

The captain asked for every card to have a mini-map like VS Code's, on its right side, to see a long card whole and move through it.

## Where it lives

src/renderer/src/cards (CardMiniMap.tsx, cardMiniMapRead.ts, cardMiniMap.css), src/renderer/src/design/cards/cardMiniMapSlot.tsx, with hooks in src/renderer/src/design/cards/ResponseCard.tsx (the body's ref, the padding at its end and the map after the middle) and src/renderer/src/main.tsx (`lendCardMiniMap`), the `data-card-mini-map-undrawn` mark on the conversation's spaces for rounds it does not draw in src/renderer/src/app/ConversationCard.tsx, src/renderer/src/plugins/frames (frameMapAsk.ts, with hooks in frameController.ts), src/shared/plugins (frameMapScript.ts and frameMapSketch.ts, with hooks in frameScript.ts and bridge.ts, and the repinned `FRAME_BRIDGE_SHA256`), the setting in src/shared/preferences.ts, src/shared/settingValues.ts, src/shared/cardMiniMapActions.ts, src/shared/appearanceActions.ts, src/core/storage/settingsStore.ts, src/core/connection (cardCompatibility, viewHello), src/shared/contract-changes/card-mini-map.md, src/renderer/src/app/appearance.ts, src/renderer/src/settings/AppearanceTab.tsx, src/shared/settingsPlaces.ts and the panel change lists, docs/renderer.md ("The card mini-map"), docs/keyboard.md, docs/live-prototype-security.md, docs/ui-plugins.md, docs/saved-data-compatibility.md, the design skill's ResponseCard page, the docs site's cards-and-decisions page, and tests/browser/card-mini-map.test.tsx with src/core/core.settingsParity.forkSwitches.test.ts

## Checked against upstream

Upstream release v0.8.20 and main a5f3b9c006 have no mini-map (git grep -i "mini-map\|minimap" finds none in src/). Upstream's bridge has no `map-read` message.

## For the merge

Keep. The hooks in upstream files are small: in ResponseCard.tsx the body's `ref`, the `...miniMap.bodyStyle` after `bodyStyle`, `{miniMap.node}` right after the middle, and the body's padding written as four longhands (`paddingTop`, `paddingInlineEnd`, `paddingBottom`, `paddingInlineStart`) in place of upstream's `padding: "0 20px 12px"`: the map's room replaces `paddingInlineEnd`, and React clears a longhand it drops without putting a shorthand's part back, so a merge that keeps upstream's shorthand leaves the body with no padding at its end whenever the map goes while its card stays shown; in frameController.ts the `map` field, the two message cases, `this.map.moved()` on `ready` and `this.map.clear()` on dispose; in ConversationCard.tsx the `data-card-mini-map-undrawn` attribute on the `conversation-space` rows, which the map draws as a block, so a merge that drops it leaves a long conversation's map blank above and below its drawn rounds; in frameScript.ts the splice and the `map-read` branch; in bridge.ts the two messages and the `map-read` host message. Any upstream change to the bridge script moves `FRAME_BRIDGE_SHA256`, which is repinned from the merged script. The map sits in an anchor of no height so the presentation shell's `chromeParts` adds nothing for it; keep it outside `[data-card-middle]` and `[data-card-body]` if upstream reshapes the card.
