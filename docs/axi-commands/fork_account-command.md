# The account command

`infinitary-axi account` (fork) lists, adds, edits, tests and removes the accounts of Settings → Intelligence (`docs/helper/fork_account-commands.md`).

- Its jobs are an operation of the door's own,
  `captain.accounts`,
  beside `captain.request`:
  a job sends the published contract's requests itself,
  as the command's,
  and outlasts the command process that started it.
- A job still running answers exit code 75 with a first line `continue: wait <job> --after <revision>`,
  and the launcher asks again with those words until the job ends,
  so one command stays one command however long a model's check takes.
- A key is read from `--key-file` or, with a last `-`, from standard input, which the launcher sends as the form field `typed` and never as an argument.
- A computer whose window controls a first mate elsewhere relays the command's reads and refuses its jobs, which run only at the first mate's own door.
- A program of the crew is refused every job.

`src/core/axi/fork_accountCommands.integration.test.ts` runs the real launcher for each of these but the terminal's hidden echo and the relay's refusal.
