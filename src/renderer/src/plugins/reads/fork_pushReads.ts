import type { forkPushes } from "@shared/fork_pushes";
import type { ReadApi } from "./executor";

/** How the read executor hears each of the fork's own pushes, spread into its table (./appExecutor.ts). */
export const forkPushReads: Record<keyof typeof forkPushes, ReadApi["onPush"]> = {
  // The switch for saying a card's button: no read names it; its own state follows it.
  "inf:settings:card-button-words": (_channel, listener) =>
    window.infinitary.settings.onCardButtonWords(listener),
  // The version About shows: the window's main process follows it (src/main/fork_aboutVersion.ts), no page does.
  "inf:settings:about-build-version": () => () => {},
};
