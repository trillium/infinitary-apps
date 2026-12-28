import { openDatabase } from "../../../src/core/storage/db";
import { seedTask } from "../../../src/core/tasks/seedTask";
import { TaskService } from "../../../src/core/tasks/taskService";
import { bandedPng, type SeedPicture, storeCardWithPictures } from "../browserCardPictures";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "card-new-picture-group";

/** The card's thread, which the window reads when the card shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [CARD_ID]]];

type Words = { title: string; single: SeedPicture; group: SeedPicture[] };

const img = (picture: SeedPicture) => `<img src="${picture.path}" alt="${picture.alt}">`;

/**
 * A crewmate's card showing two new views: one picture alone in a figure
 * marked new, and a group of pictures marked new as a whole, each picture a
 * file it wrote into its working copy.
 */
export default async function seed(
  userDataDir: string,
  { title, single, group }: Words,
): Promise<void> {
  const db = openDatabase(userDataDir);
  try {
    const task = seedTask(new TaskService({ db, strict: true }), {
      id: "new-picture-group",
      title: "Add the phone settings screens",
      status: "queued",
      startPolicy: "on-request",
    });
    await storeCardWithPictures(
      db,
      userDataDir,
      {
        id: CARD_ID,
        taskId: task.id,
        author: "crewmate",
        meta: "crewmate",
        priority: 15,
        title,
        body:
          "<p>Two new views.</p>" +
          `<figure data-inf-new>${img(single)}<figcaption>The desktop settings</figcaption></figure>` +
          `<figure class="inf-pictures" data-inf-new>${group.map(img).join("")}<figcaption>The phone settings</figcaption></figure>`,
        status: "ready",
        createdAt: Date.now(),
        actions: [],
      },
      [single, ...group].map((picture, index) => ({
        path: picture.path,
        bytes: bandedPng(picture, 30 + index * 12),
      })),
    );
  } finally {
    db.close();
  }
}
