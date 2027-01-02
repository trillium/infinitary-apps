# A phone request that names its parts compares nothing

Repo rule: this is how this repository's phone check chooses parts, and no app behavior reads it.

A request with `parts` runs those parts whatever the change reaches,
so nothing it deals depends on comparing the branch with its base.
That comparison costs minutes:
git holds none of the phone's generated files,
so the chooser writes them all for each version it compares (`docs/testing/phone-files.md`).
`phone.yml` therefore hands the chooser `HEAD` as the base of such a request,
whatever its `base` input says,
as the phone release's own step does.
The chooser then writes no version,
and the step that packs the files for the phone Macs writes the request's own once.

Two things follow:

- The run's summary and `phone-placement` list no parts the change reaches; the summary says the named parts run whatever it reaches.
- A `base` that names no commit or branch does not refuse the request.

A request that names no parts reads its `base` as `docs/testing.md`, "The phone check on request", says.
`tests/fork_named-phone-requests.test.ts` holds both.
