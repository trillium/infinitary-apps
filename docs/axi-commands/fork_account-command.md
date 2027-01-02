# The account command

`infinitary-axi account` (fork) lists, adds, edits, tests and removes the accounts of Settings → Intelligence (`docs/helper/fork_account-commands.md`).

- Its jobs are asked through one request of the published contract,
  `inf:connector:account-setup`,
  sent with `captain.request` as every other request of the command is:
  a job sends the contract's own requests itself,
  as the command's,
  and outlasts the command process that started it.
- A job still running answers exit code 75 with a first line `continue: wait <job> --after <revision>`,
  and the launcher asks again with those words until the job ends,
  so one command stays one command however long a model's check takes.
- A key is read from `--key-file` or, with a last `-`, from standard input, which the launcher sends as the value of `--key-stdin`, a flag it refuses when typed.
- A computer whose window controls a first mate elsewhere relays the command's requests, the job's among them, to the first mate's computer.
- A program of the crew is refused every job.
- With Set up accounts off, `add`, `edit`, `test`, `remove` and `answer` are refused before anything is sent; `list`, `show`, `providers`, `wait` and `cancel` still answer.
- An account on another computer is listed and shown, and changed in Settings, under that computer's tab.
- A computer that is out of reach is named under the list, with how old what it said of its accounts is.

`src/core/axi/fork_accountCommands.integration.test.ts` runs the real launcher for each of these but the terminal's hidden echo and the relay.
