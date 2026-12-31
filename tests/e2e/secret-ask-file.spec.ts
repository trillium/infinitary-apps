import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { decode } from "@toon-format/toon";
import { hostEnv } from "../../src/core/hostEnv";
import { SECRET_ASK_WORDS } from "../../src/core/secrets/commandWords";
import { SECRETS_COMMAND } from "../../src/core/secrets/requests";
import { SECRET_ASK_CARD_WORDS } from "../../src/shared/secrets";
import { cardBody } from "./frames";
import { heroShot, regionShot } from "./pictures";
import { savedText } from "./savedText";
import { launchSecrets, type SecretsJourneyGlobal } from "./secretsHarness";
import { shownCard } from "./stack";

const TASK = { id: "secret-ask-file-proof-task", title: "Ship the iOS build" };
const KEY = { name: "App Store key", scope: "App Manager", value: "ascii_invented_drop_441_key" };
const REASON = "Upload the build to TestFlight";

// Intent: FORK-441 piece 2, the captain's third path and their "press-save"
// answer: a crewmate asks with a scope and a file mark; the captain drops a
// credentials file in the ask's folder; Infinitary reads it, removes it and
// fills the card, and the captain's Save keeps it, with no agent reading the
// value. Data: an invented key; the real app, renderer, IPC, task command,
// watcher, journal and sealed files over the disposable custody of
// `launchSecrets`. Completion: the card shows the file as the answer, the
// file and folder are gone, Secrets lists the key, Use history says it was
// kept from a dropped file, and no saved file of the data folder holds the
// value outside the sealed one. Prerequisites: Electron and the built
// renderer; no account, native store or network. Shared resources: none.
test("a dropped credentials file fills an ask's card and Save keeps it, with no agent reading it", async () => {
  const launched = await launchSecrets();
  const { app, page, userDataDir } = launched;
  try {
    const shell = await app.evaluate(
      (_electron, task) =>
        (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(({ services }) => {
          if (!services.taskCommands) throw new Error("No task channel in the isolated app.");
          services.tasks.create({ ...task, prompt: task.title, repoId: null });
          return services.taskCommands.grant("secret-ask-file-proof", {
            secrets: services.secrets.commandFor({ task: task.id }),
          });
        }),
      TASK,
    );
    const [bin] = shell.path;
    if (!bin) throw new Error("The task channel supplied no command folder.");
    const secrets = JSON.stringify([{ name: KEY.name, scope: KEY.scope, file: "AuthKey_*.p8" }]);
    const asked = await promisify(execFile)(
      join(bin, SECRETS_COMMAND),
      ["ask", "--secrets", secrets, "--reason", REASON, "--id", "testflight-key"],
      {
        env: { ...hostEnv(), ...shell.env, PATH: [...shell.path, hostEnv().PATH].join(":") },
        encoding: "utf8",
      },
    );
    expect(decode(asked.stdout)).toEqual({
      ask: { ask: "testflight-key", state: "waiting" },
      help: SECRET_ASK_WORDS.waiting,
    });

    const title = SECRET_ASK_CARD_WORDS.title([KEY.name], false);
    const card = shownCard(page, title);
    await expect(card).toBeVisible();
    await expect(cardBody(page, title).locator("body")).toContainText(REASON);
    await expect(card.getByText(SECRET_ASK_CARD_WORDS.scope(KEY.scope))).toBeVisible();
    // The drop strip: a choose button, the folder, the template, and no value anywhere.
    await expect(
      card.getByRole("button", { name: SECRET_ASK_CARD_WORDS.dropChoose }),
    ).toBeVisible();
    await expect(
      card.getByRole("button", { name: SECRET_ASK_CARD_WORDS.dropTemplate }),
    ).toBeVisible();
    await expect(card.getByRole("button", { name: SECRET_ASK_CARD_WORDS.dropShow })).toBeVisible();
    // The app's own window promises the removal read below; a paired browser's page cannot.
    await expect(card.getByText(SECRET_ASK_CARD_WORDS.dropNote)).toBeVisible();
    // Save template gives the captain a file of names and scopes, never a value.
    await card.getByRole("button", { name: SECRET_ASK_CARD_WORDS.dropTemplate }).click();
    // The host saves it into this computer's Downloads, inside the scratch home.
    const downloads = await app.evaluate(({ app: electron }) => electron.getPath("downloads"));
    const saved = join(downloads, "secrets-template.env");
    await expect(
      card.getByText(SECRET_ASK_CARD_WORDS.dropTemplateSaved("secrets-template.env")),
    ).toBeVisible();
    await expect.poll(() => existsSync(saved)).toBe(true);
    const template = readFileSync(saved, "utf8");
    expect(template).toContain(KEY.name);
    expect(template).toContain(KEY.scope);
    expect(template).toContain("AuthKey_*.p8");
    expect(template).not.toContain(KEY.value);

    // The home made the ask's folder, 0700, under the data folder.
    const root = join(userDataDir, "secrets-drop");
    await expect
      .poll(() => existsSync(root) && readdirSync(root).some((n) => !n.startsWith(".")))
      .toBe(true);
    const folder = join(root, readdirSync(root).filter((n) => !n.startsWith("."))[0] ?? "");
    const evidence = process.env.INFINITARY_TASK_EVIDENCE_DIR;
    const picture = evidence && test.info().repeatEachIndex === 0;
    if (picture) await regionShot(card, join(evidence, "secret-ask-file-waiting.png"));
    // e2e-fixture: input -- Drop the credentials file the captain puts in the ask's own folder.
    writeFileSync(join(folder, "AuthKey_ABC123.p8"), `${KEY.value}\n`);

    const filled = card.locator('[data-secret-ask-filled="s1"]');
    await expect(filled).toHaveText(SECRET_ASK_CARD_WORDS.dropFilled("AuthKey_ABC123.p8"));
    // The file is gone as soon as the home holds it, before Save.
    expect(existsSync(join(folder, "AuthKey_ABC123.p8"))).toBe(false);
    if (picture) {
      await regionShot(card, join(evidence, "secret-ask-file-filled.png"));
      await heroShot(app, page, { region: card, name: "secrets-ask-dropped-file" });
    }
    const save = card.getByRole("button", { name: SECRET_ASK_CARD_WORDS.save(false) });
    await save.click();
    await expect(card).toHaveCount(0);
    await expect.poll(() => existsSync(folder)).toBe(false);

    const kept = await app.evaluate(() =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async ({ services }) => {
        const view = await services.secrets.view();
        return {
          entries: view.entries.map((entry) => [entry.label, entry.version]),
          dropped: view.history.map((item) => item.dropped),
        };
      }),
    );
    expect(kept.entries).toEqual([[KEY.name, 1]]);
    expect(kept.dropped).toEqual(["AuthKey_ABC123.p8"]);
    for (const { file, text } of savedText(userDataDir)) {
      expect(text, file).not.toContain(KEY.value);
      expect(text, file).not.toContain(Buffer.from(KEY.value).toString("base64"));
    }
  } finally {
    await launched.close();
  }
});
