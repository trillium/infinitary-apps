import { displayTaskKey, projectNameParts, splitTaskKey } from "@shared/taskKeys";
import type { TaskBoard } from "@shared/tasks";
import { useSyncExternalStore } from "react";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { useShellStore } from "./store";

/**
 * The window's task key names (docs/task-keys.md): each project's name part
 * by short key, read from the board's projects, and whether the Task keys
 * setting draws them. Every place that draws a key reads this one store, so
 * the setting turns every key at once, and a stored key stays the identity
 * wherever a name is drawn.
 */
export type TaskKeyNames = {
  /** Each project's name part by short key, whatever the setting: a `name-number` written in words reads as its key. */
  names: ReadonlyMap<string, string>;
  /** The name parts the window draws: `names` while the setting is on, none while it is off. */
  labels: ReadonlyMap<string, string>;
};

const NONE: ReadonlyMap<string, string> = new Map();
let names: ReadonlyMap<string, string> = NONE;
let on = useShellStore.getState().taskKeyNames;
let snapshot: TaskKeyNames = compute();
let started = false;
const listeners = new Set<() => void>();

function compute(): TaskKeyNames {
  return { names, labels: on ? names : NONE };
}

function notify(): void {
  snapshot = compute();
  for (const listener of listeners) listener();
}

function start(): void {
  if (started) return;
  started = true;
  on = useShellStore.getState().taskKeyNames;
  useShellStore.subscribe((state) => {
    if (state.taskKeyNames === on) return;
    on = state.taskKeyNames;
    notify();
  });
  appReadExecutor().subscribe(
    "tasks.board",
    { closed: false },
    {
      onValue: (value) => {
        const next = projectNameParts((value as TaskBoard).projects);
        // A board push that moves no name draws nothing again.
        if ([...next].join("\n") === [...names].join("\n")) return;
        names = next;
        notify();
      },
      onError: () => {},
    },
  );
}

export const taskKeyNames = {
  subscribe(listener: () => void): () => void {
    start();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  state(): TaskKeyNames {
    return snapshot;
  },
};

export function useTaskKeyNames(): TaskKeyNames {
  return useSyncExternalStore(taskKeyNames.subscribe, taskKeyNames.state, taskKeyNames.state);
}

/** The words a key's project part is drawn with, or undefined while it is drawn as stored. */
export function useProjectLabel(key: string): string | undefined {
  const { labels } = useTaskKeyNames();
  return labels.get(splitTaskKey(key)?.project ?? "");
}

/** The key as the window draws it now (`displayTaskKey`), outside React. */
export function drawnTaskKey(key: string): string {
  start();
  return displayTaskKey(key, snapshot.labels);
}

/** The key as the window draws it now, for words a component writes. */
export function useDrawnTaskKey(key: string): string {
  return displayTaskKey(key, useTaskKeyNames().labels);
}
