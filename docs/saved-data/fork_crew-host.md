# A crew host's files

`hosts/<id>/` and `run-number.json` are in the data folder only where a development run asked for a crew host (`docs/helper/fork_crew-host.md`).
A build from before them reads neither, and a folder without them needs no migration: the first start to ask takes number 1.
A home's move and its standby copies leave both behind, since a host's conversations end with the computer it runs on.

`crewmates/<task>/host/` is part of its task's folder and goes where that goes.
Its `holder` names a process of one computer, so on another, or after a restart, it names none that lives and the next host takes the task.

`claude-store-leases/` and `task-browser-kept-use/`, made only while the development switch is on, hold which process uses a Claude account's folder or the kept browser profiles now.
Each entry names a process that lives, one whose process is gone counts for nothing, and a build that reads neither loses nothing by them.
