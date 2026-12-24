import type { DeviceView, OwnComputerNames } from "@shared/devices";
import { type ComputerNames, computerLinkNames, NO_COMPUTERS } from "@shared/linkify";
import { useSyncExternalStore } from "react";
import { useShellStore } from "../app/store";
import { readPageComputerNamesWith } from "../webView/pageComputers";

/**
 * The short names of the person's own computers that card words link, such
 * as `macbook:8300` (`computerLinkNames`, src/shared/linkify.ts): read from
 * the first mate this window shows on the first ask, kept as the device list
 * changes, with this computer's own names read again on each change, since a
 * rename of it changes no device. A window with no device list yet links none,
 * and none links while Settings, Appearance turns computer links off.
 */
let names: ComputerNames = NO_COMPUTERS;
let devices: readonly DeviceView[] = [];
let own: OwnComputerNames | undefined;
let started = false;
const listeners = new Set<() => void>();

function update(): void {
  const next = computerLinkNames(devices, own);
  if (next.size === names.size && [...next].every((name) => names.has(name))) return;
  names = next;
  for (const listener of listeners) listener();
}

function start(): void {
  if (started) return;
  started = true;
  const api = window.infinitary?.devices;
  if (!api) return;
  const readOwn = () =>
    api.ownName().then(
      (read) => {
        own = read;
        update();
      },
      () => undefined,
    );
  // A push that lands before the first read's answer is newer than that answer.
  let heard = false;
  api.onDevices((list) => {
    heard = true;
    devices = list;
    update();
    void readOwn();
  });
  void api.list().then(
    (list) => {
      if (heard) return;
      devices = list;
      update();
    },
    () => undefined,
  );
  void readOwn();
}

const linked = (): ComputerNames => (useShellStore.getState().computerLinks ? names : NO_COMPUTERS);

/** The names as they stand now, for a press handled outside React. */
export function computerNames(): ComputerNames {
  start();
  return linked();
}

readPageComputerNamesWith(computerNames);

function subscribe(listener: () => void): () => void {
  start();
  listeners.add(listener);
  const unfollow = useShellStore.subscribe((state, was) => {
    if (state.computerLinks !== was.computerLinks) listener();
  });
  return () => {
    listeners.delete(listener);
    unfollow();
  };
}

/** A render with no window to follow, such as a static one, reads the names as they stand and starts no read. */
const namesAsTheyStand = (): ComputerNames => linked();

/** The names, drawing again when they change. */
export function useComputerNames(): ComputerNames {
  return useSyncExternalStore(subscribe, computerNames, namesAsTheyStand);
}
