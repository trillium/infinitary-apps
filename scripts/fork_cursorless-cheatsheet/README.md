# The Cursorless cheatsheet page

Cursorless's own cheatsheet page for what Infinitary's window answers, served over HTTP to the person's own computers (`docs/hats.md`, "The cheatsheet").
Open Cursorless cheatsheet (⌃⌥/ on a Mac) and Talon's "cursorless cheat sheet" open the address saved in Settings → Keyboard → Cursorless → Cheatsheet page.

| File | What it does |
| --- | --- |
| `template.html` | Cursorless's own cheatsheet page, from the Cursorless VS Code extension 1.1.1782, MIT (`LICENSE`); its `cheatsheet-data` script is what the page draws |
| `page.ts` | Writes `index.html` from the template and `buildCheatsheetData` (`src/renderer/src/hats/fork_cheatsheetPage.ts`), in the words of a Talon file when one is given |
| `refresh.sh` | Copies `~/.cursorless/state.json` from the computer Talon runs on over ssh, keeping the last copy when it does not answer, then runs `page.ts` |
| `serve.sh` | Serves the site folder on port 8799 of this computer's Tailscale IPv4 address alone |
| `install.sh` | Writes and starts the launch agents `com.trillium.cursorless-cheatsheet` (serve) and `com.trillium.cursorless-cheatsheet.refresh` (hourly), pointing at this checkout |

The page lists what the checkout's support table says the window answers, so the checkout the agents run from should hold the build the computers run.

To run it on the computer that serves the page, from a checkout with its packages installed:

```sh
scripts/fork_cursorless-cheatsheet/install.sh --words-from <user>@<computer Talon runs on>
```

Then save `http://<that computer's tailnet name>:8799/` as the Cheatsheet page.
Infinitary opens plain http only on the computer itself or on one of the person's computers by its short name, so the short name works where a full tailnet name is refused.

To stop it: `launchctl bootout gui/$(id -u)/com.trillium.cursorless-cheatsheet` and the same with `.refresh`, then delete the two plists in `~/Library/LaunchAgents`.
