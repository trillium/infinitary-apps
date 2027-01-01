import type { CoreInvokeChannel } from "@shared/ipc";

/**
 * The requests that need to know who watches: the pictures go to it alone.
 * Only a window asks them, so `infinitary-axi` reaches none (`commandReaches`).
 */
export const VIEWER_CHANNELS: ReadonlySet<CoreInvokeChannel> = new Set<CoreInvokeChannel>([
  "inf:browser:watch",
  "inf:browser:unwatch",
  "inf:browser:size",
  // This computer's window, named by its own connection: it says it is
  // open, and holds the crew's saved work while it installs an update.
  "inf:own-window:here",
  "inf:update:hold",
  // It says whether it holds words not yet sent, on that same connection.
  "inf:own-window:unsent-words",
  // A Copy value's value goes to the window that was asked to write it, alone.
  "inf:own-window:secret-copy",
  // A window in a program of its own, named by its connection, says whether it is in front
  // and whether someone is at its computer.
  "inf:window:front",
  "inf:window:someone-here",
  // A window or a phone, named by its connection, says which card it shows in front.
  "inf:screens:shown",
  // A window's call: its audio, its card and its end reach the window that started it.
  "inf:call:start",
  "inf:call:audio",
  "inf:call:card",
  "inf:call:moved",
  "inf:call:output",
  "inf:call:end",
  // A paired browser's frames are its own: its key, and the mounts it made (docs/browser-door.md, "Frames").
  "inf:browsers:frame-mount",
  "inf:browsers:frame-unmount",
  // Its notifications too: the subscription is the asking browser's (docs/browser-door.md, "Notifications").
  "inf:browsers:push-key",
  "inf:browsers:push",
]);
