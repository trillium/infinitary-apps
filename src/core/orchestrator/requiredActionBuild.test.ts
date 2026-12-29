/**
 * The fork's builds are named by the date and time they were made (docs/alpha.md, "Fork versions").
 * A step that waits for a computer to run one of them names it so, and is checked off when that
 * computer says it runs that build or a later one (docs/required-actions.md, "Observed completion").
 */
import { declaredRequiredActionsSchema } from "@shared/requiredActions";
import { expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import { seedTask } from "../tasks/seedTask";

fakeCrewTimersEachTest();

it("checks off a step that names a build by its date and time once the computer runs a later one", () => {
  const { tasks, supervisor } = setup(fakeCrewmate());
  seedTask(tasks, { id: "source", title: "Read the shop PC's scanner", status: "completed" });
  const actions = declaredRequiredActionsSchema.parse([
    {
      id: "update-shop-pc",
      target: "the shop PC",
      title: "Update the shop PC",
      consequence: "The scanner stays unread until then.",
      whyOnlyYou: "Updating that PC needs its password, which the crew does not have.",
      instructions: ["Open Infinitary there and choose Update."],
      criterion: "The shop PC runs the new build.",
      prerequisites: [],
      completion: {
        kind: "device-version",
        deviceId: "shop-pc",
        minVersion: "0.8.19+20261218.1430",
      },
    },
  ]);
  tasks.delivery.declareRequiredActions("source", { cardId: "c1", offerId: "o1", actions }, true);
  const id = tasks.listOpen().find((task) => task.delivery?.captainAction)?.id ?? "missing";
  const says = (app: string) => {
    supervisor.observeRequiredActionDevice("shop-pc", { app, takesWork: true });
    return tasks.get(id)?.delivery?.captainAction?.state;
  };

  for (const older of ["0.8.18+20261231.2359", "0.8.19-fork.30", "0.8.19+20261218.0905"])
    expect(says(older)).toBe("ready");
  expect(says("0.8.19+20261218.2253")).toBe("checked");
});
