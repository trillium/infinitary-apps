import { z } from "zod";
import { projectCanvasArgsSchema, projectCanvasSchema } from "../fork_projectCanvas/schema";
import {
  projectMapSettingSchema,
  projectStagesChangeResultSchema,
  projectStagesChangeSchema,
  projectStagesReadSchema,
} from "../projectStages";
import type { ChannelDeclaration } from "./common";

/** The project map's requests (docs/project-stages.md). */
export const projectStagesChannels = {
  // Each active project's stage, goal, track and gate results, the shared
  // ladder and the tracks; one project when named. No projects while Project map is off.
  "inf:project-stages:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().optional()]),
    response: projectStagesReadSchema,
  },
  // One change to the ladder, a goal, a track, a project's own gate or a
  // task's link; a refusal throws its words and nothing is written.
  "inf:project-stages:change": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([projectStagesChangeSchema]),
    response: projectStagesChangeResultSchema,
  },
  // The project canvas, laid out and drawn at the home: every project's, or
  // one project's when named (docs/project-stages.md, "The canvas"). It
  // answers from what is stored and never waits on git; a one-project answer
  // says when its results were last measured against the main line and
  // whether a new measure runs. Empty while Project map is off.
  "inf:project-stages:canvas": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([projectCanvasArgsSchema]),
    response: projectCanvasSchema,
  },
  // The same canvas as a card's figure, for the first mate to put in a card's
  // body as it is: a diagram block the card tool draws (docs/project-stages.md,
  // "On a card"). One project's by its id, or every project's for null. The
  // argument is asked for, never left out: a read that takes none is answered
  // into every browser test's page (tests/helpers/browserFreshHome.ts), and
  // this figure's script element would end that page's own inline script.
  "inf:project-stages:figure": {
    effect: "read",
    surface: "core",
    reach: "home",
    request: z.tuple([z.string().trim().min(1).max(64).nullable()]),
    response: z.object({ figure: z.string() }),
  },
  // The first mate's show-project-map: the captain's window opens the task
  // board's Map view, on one project when named, and nothing is stored. It
  // answers the project it named, or null for every project.
  "inf:project-stages:show": {
    effect: "change",
    surface: "core",
    reach: "home",
    request: z.tuple([z.string().trim().min(1).max(64).optional()]),
    response: z.object({
      project: z.object({ id: z.string(), name: z.string() }).nullable(),
    }),
  },
  // The Project map setting, on in every home (docs/project-stages.md, "The setting").
  "inf:settings:project-map:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: projectMapSettingSchema,
  },
  "inf:settings:project-map:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([projectMapSettingSchema]),
    response: projectMapSettingSchema,
  },
} as const satisfies Record<string, ChannelDeclaration>;
