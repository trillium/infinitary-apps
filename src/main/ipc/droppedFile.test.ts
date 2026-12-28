import { mkdir, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { removeDroppedFile } from "./droppedFile";

// Intent: FORK-441's plan, the window that sent a file as bytes removes its own
// copy once the home holds the values, and never anything but a plain file it owns.
describe("removing a file this window sent as bytes", () => {
  it("removes a plain file the user owns and refuses a folder, a link, another user's file and a missing one", async () => {
    const dir = scratchDir("drop-remove-");
    const file = join(dir, "creds.env");
    await writeFile(file, "A=1\n");
    await mkdir(join(dir, "folder"));
    await symlink(file, join(dir, "link.env"));
    await expect(removeDroppedFile(join(dir, "folder"))).rejects.toThrow();
    await expect(removeDroppedFile(join(dir, "link.env"))).rejects.toThrow();
    await expect(removeDroppedFile(file, (process.getuid?.() ?? 0) + 1)).rejects.toThrow();
    await expect(removeDroppedFile(join(dir, "missing"))).rejects.toThrow();
    await stat(file);
    await removeDroppedFile(file);
    await expect(stat(file)).rejects.toThrow();
  });
});
