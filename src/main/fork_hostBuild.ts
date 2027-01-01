import { realpath } from "node:fs/promises";
import { dirname } from "node:path";
import type { HostBuild } from "@core/crewHost/fork_hostFolder";
import { app } from "electron";
import { ownBuildIdentity } from "./buildIdentity";

/** This process's build as the app and its crew hosts compare them, by the folder it runs from. */
export async function ownHostBuild(): Promise<HostBuild> {
  return {
    folder: await realpath(app.isPackaged ? dirname(process.resourcesPath) : app.getAppPath()),
    version: app.getVersion(),
    commit: ownBuildIdentity().commit ?? null,
  };
}
