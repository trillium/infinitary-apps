import { defineConfig } from "vitest/config";
import config from "../vitest.config.ts";

/**
 * The most integration files the branch check's round of the tests a change reaches runs at once
 * (`reachArgs`, scripts/unit-repeats.ts).
 *
 * `integrationWorkers` (scripts/job-cores.ts) starts four on a hosted runner of 16 GB, counting 2 GiB for each with the
 * programs its file starts. The longest three hold more: recordReader.integration.test.ts 3.6 to 4.3 GB and a child of
 * 1 GB, placedCallbacks.test.ts 2.5 to 3.4 GB and signInResume.test.ts 2.4 to 2.8 GB, beside Vitest's own 2.1 to 2.7 GB.
 * A part's longest files start first, so they were at work together: four at once left 653 MiB free or lost the runner,
 * and three left 622 MiB.
 *
 * The limit is a project's own setting, since Vitest hands `--maxWorkers` to no project that names a count.
 */
const INTEGRATION_FILES_AT_ONCE = 2;

/** vitest.config.ts with that limit on the `integration` project, and nothing else changed. */
export default defineConfig({
  ...config,
  test: {
    ...config.test,
    projects: config.test?.projects?.map((project) =>
      typeof project === "object" && "test" in project && project.test?.name === "integration"
        ? {
            ...project,
            test: {
              ...project.test,
              maxWorkers: Math.min(Number(project.test.maxWorkers), INTEGRATION_FILES_AT_ONCE),
            },
          }
        : project,
    ),
  },
});
