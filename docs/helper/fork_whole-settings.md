# Every setting on the iPhone

The iPhone and iPad app's Settings has a page, All settings, that lists every setting of the first mate's computer: the ones it changes there, and the ones it leaves out with the reason.
Fork only: the Android app has no such page.

## What counts as every setting

Two lists name everything Settings on a computer can change:
the action catalog (`ACTIONS`, `primitives/app-actions.md`) and the acts outside it (`ADMIN_ACTS`, `docs/helper/fork_admin-controls.md`).
`WHOLE_SETTINGS_TABLE` (`src/shared/fork_wholeSettingsTable.ts`) names each of them once, either offered on the page or left out with its ground.
A setting the computer's Settings has that neither list holds, since no request of the catalog runs it, is left out in `WHOLE_SETTINGS_BESIDE`, by a name of its own.
Every row of the computer's Settings (`SETTINGS_PLACES`) is named by an entry:
as its `place`,
among the rows it also stands for (`also`),
or as one that keeps nothing to change (`WHOLE_ROWS_NOT_SETTINGS`).
`src/core/dispatcher/fork_wholeSettingsTable.test.ts` fails when a setting is in neither list,
when a row of Settings is named nowhere,
when an offered one cannot be drawn,
worded or sent,
and when this page's table below no longer matches.

Of them, 130 settings are offered and 167 are left out.

## The page

The computer serves the page; the phone draws what it is served.
`inf:whole-settings:get` answers the sections of the computer's own Settings,
each offered setting as a row,
and each setting left out with its reason,
worded in the phone's language where the catalog has it.
A row holds its title and its fields: a switch, a choice, a number, a line of text or a list of lines.
Each field holds the value the computer keeps, read from the setting's own reading:
`null` where the computer keeps none,
and no value at all where the row cannot tell, such as the switch of whichever account is chosen.
The phone draws a value left out as no choice made, never as off or none.
A field's choices are the ones its value allows, worded as the computer's own Settings words them (`CHOICE_WORDS`),
or the computer's own list where the value names an account (the first mate's and each other computer's, with its provider and computer;
only the first mate's own for the account that runs it),
a computer,
where a project's tasks may run,
a project,
a model,
a provider,
an integration,
an automation,
a kept job,
a private site,
a saved website sign-in,
a use or a provider of decision models,
a connected program,
an ambient style,
a call's voice,
a language or a theme.
An account or a saved site that another computer keeps is a choice of its own, named with that computer:
its change goes to that computer unless the row's Computer field names another (`sentAs`).
A call's voice belongs to one model, and the computer lists the voices of the model calls use now alone,
so the row draws no source and no model: a voice goes with the ones calls use now (`carried`), and with no model in use the row draws no voice.
Changing the model stays with the computer (`live-voice-model`, under Not on this page).
A field with a list is always a choice, so no id is typed in its place:
where the list is empty, or the computer could not read it, the phone says there is nothing to choose.
What stays typed is what a person names themselves: a name, a label, an address, notes, a site to allow and a font's family name.
`inf:whole-settings:change` takes one row's fields and answers the row as it stands afterwards, the refusal, or the question it asks first.

A change runs as the person's own click in Settings does.
A catalog line builds its request with `actionRequest`, is refused by the line's own `refuses`, and is sent on the line's own channel as the captain; an act runs its own `run`.
So the setting's owner keeps it, applies its rules and writes the Activity line a click writes.

The computer asks before it runs a change that ends something: a row marked `danger` (a removal, a sign-out, a restart, a reset),
and a shorter time for kept working files where files would go.
It answers such a change with `asks`: what the person chose, by each field's name, and what the change ends,
in the words the catalog's line reads back before the first mate runs it (`says`) or the words the computer's Settings asks with (`QUESTIONS`):
the count of tasks whose kept files go, both kinds of outside content where none is chosen,
and for a device what its removal ends, its tasks and its sign-ins there or a phone's link.
Nothing runs until the same change comes again with `sure`, which the phone sends on the person's yes.

A change that did nothing is a refusal.
A request's own answer says so in its own way (`ANSWERS`):
a computer that was not asked, a restart that was refused, a job whose removal did not finish, a tool that did not install, a check that could not run.
A check that ran answers what it found (`found`), which the phone shows on the row's page.
A refusal of a value names its field as the page does.

A switch whose turning on is an agreement the computer shows beside it,
what Diagnostics and Contribution share and a decision model's disclosure,
is served `offOnly`:
the phone turns it off,
and the computer refuses a phone that turns it on.

## What a phone may reach

Both requests answer the captain's own devices only: the first mate and a work computer are refused, and a device paired read-only is refused the change as it is refused every other.
The terminal command and a connected program are refused the change, by the request itself (`askedFromTheCommand`):
a row sends its setting's request as the person,
so through a row either would reach what its own door refuses or asks about first,
such as the switch that lets the crew run the command.
Each has the setting's own request where its door admits it.
A row sends only the line's own request,
and only one that already answers a paired device (`reach: "views"`);
an act's requests are held to the same rule as it runs (`wholeReaches`),
and none is one only a window's own program or the person at the computer asks.
Two requests that otherwise stay with the first mate's computer are reached through the page, the window's look and the start at login (`WHOLE_HOME_CHANNELS`), and the table's test fails for a third.
No row sends a request the Activity feed hides for the key it can carry or the link it answers (`hiddenRequest`, `src/core/toolActivity/credentialRequests.ts`).
A row's current value is the catalog's own reading of it (`readValue`) or the act's `current`, the same trimmed value the first mate is told, so it holds no secret.
No row takes a key, a token, a password or a joining link, and no row names a program for the computer to run or a file for it to read.
Secrets is not served at all: the computer answers Secrets only to a computer's own window (`docs/view.md`, "Settings on a view").

## The settings left out

The page's last row, Not on this page, lists each of them with its reason.
The settings beside the table are the last of their ground's row.

| Ground | Why | Settings |
| --- | --- | --- |
| `card` | A card's own button, answered on the card. | `sharing-ask`, `card-aside`, `card-press`, `card-close`, `recovery`, `plugin-consent`, `ask-first-merge`, `spent-start`, `browser-ask-answer` |
| `task` | An act on one task, done from the task's record. | `task-actions`, `settle`, `task-interrupt` |
| `opens` | It opens something in the computer's window and changes no setting. | `release-page`, `show-whats-new`, `show-settings`, `show-task`, `show-card`, `show-project-map`, `open-log`, `device-update`, `device-address`, `device-added-address` |
| `credential` | It takes a sign-in, a key or a joining link, which is entered on the computer. | `decision-key`, `account-sign-in`, `device-sign-in`, `custom-connection`, `integration-add`, `integration-key`, `device-forge-sign-in`, `device-invite`, `device-change-address`, `device-tailscale`, `tailscale-logout`, `usage-connection`, `web-search-add`, `live-voice-key`, `claude-setup-token`, `browser-pair`, `device-log-link` |
| `flow` | One step of a sign-in or a check that starts in the computer's Settings. | `sign-in-cancel`, `custom-connection-check`, `custom-connection-recheck`, `custom-connection-discover`, `custom-connection-cancel`, `device-sign-in-cancel`, `device-custom-connection-check`, `device-custom-connection-recheck`, `device-custom-connection-discover`, `device-custom-connection-cancel`, `integration-sign-in-cancel`, `forge-sign-in-cancel`, `device-home-at-cancel`, `home-move-look-for-space` |
| `at-computer` | It needs the computer itself: a folder or a program there, or the person at it. | `hooks`, `hooks-change`, `update-password-free-off`, `project-setup`, `repo-offer-folder`, `projects-folder`, `custom-connection-file`, `allowance-reader-set`, `allowance-reader-check`, `recommendation-tool-set`, `claude-tokens-change`, `runbook-copy`, `integration-add-mcp`, `home-move`, `home-move-start-here`, `keep-home`, `web-view`, `runbooks-folder`, `browser-any-device` |
| `secrets` | The computer answers Secrets only to a computer's own window, never to a phone. | `secrets-page`, `secret-end-read`, `secret-cancel-use`, `secret-end-allowance`, `secret-rule-remove`, `secret-always`, `secret-forget`, `secrets-on-copy` |
| `window` | The window's own program on a computer keeps it, so it is set there. | `dictation`, `voice-model`, `private-details`, `update-channel`, `update-check`, `update-install`, `update-later`, `app-quit`, `command-stop`, `command-restart`, `first-mate-leave`, `first-mate-show`, `keys`, `overlay-key`, `key-reminders`, `keyboard-call-mute` |
| `asks-first` | The computer asks a question, or shows what the person agrees to, before it changes this; the first mate puts up that card on the person's words. | `kept-job-forget`, `device-ability`, `device-scheduler`, `standby-keep`, `decision-use-on`, `live-voice-model` |
| `first-mate` | The first mate's own step, not a setting. | `panel-remove`, `project-batch-answer`, `allowance-reader-offer` |
| `editor` | Its value takes an editor the page does not have: a list of rules, a schedule, a nested choice or a long text. The first mate changes it on the person's words. | `set-aside-remove`, `direction`, `own-theme`, `ambient-own-style`, `panel`, `panel-collapse`, `panel-retry`, `panel-ask-again`, `remove-panel`, `panel-allow`, `project-panel-apply`, `project-panel-set`, `project-move`, `project-tags`, `project-tag-check`, `project-stages`, `project-file-apply`, `firstmate-model`, `model-pins`, `allowed-models`, `model-only-on`, `model-use-when`, `decision-model`, `account-use-on`, `account-use-when`, `account-budget`, `cost-limit`, `automation-edit`, `integration-settings`, `integration-action-rule`, `integration-forget-place`, `forge-sign-out`, `forge-commit-identity`, `browser-sign-ins-automatic`, `connector-allowed`, `connector-answer-link`, `device-hours`, `browser-remove` |
| `here` | The phone already has it elsewhere, in its Settings, in its message box or on the card or task it belongs to. | `daily-lock-confirm`, `home-update-install`, `home-update-later`, `home-update-check`, `hats`, `project-settings`, `project-batch-control`, `runbook`, `runbook-apply`, `added-update`, `added-turn-on`, `automation-state`, `automation-pause-all`, `automation-apply`, `listing-add`, `card-link-create`, `card-link-update`, `card-link-end`, `card-link-show-decision`, `card-link-note-remove`, `call-end` |
| `there` | Only the computer's own Settings changes it: the computer takes no request for it from another device. | `reset-infinitary`, `local-seat`, `delete-inbox-notes` |

## On the iPhone

`PhoneWholeSettings` (InfinitaryKit) holds the page of one Settings sheet:
the rows last read,
the page opened inside it,
what a person chose or typed and has not sent,
what the last check found,
and this device's own switch.
`PhoneWholeSettingsView` draws it (`docs/ios.md`, "Every setting of the computer").
The phone asks the two requests with its own language, and holds no list of settings: a row, a choice or a reason the computer adds shows with no phone change.
A field kind a newer computer adds is drawn as typed words.
A switch whose value the computer left out is a choice of On or Off that starts on Choose, and Save waits for it;
none is saved as a choice of its own, for a setting that must be sent a value too.
A number's least and most are said under its field.
The change is sent as an ask that may take long (`waits: false`), and the row's page says it is working until the computer answers.
The page's key owner never takes the keys from a typed field that holds them (`PhoneStopsPage`'s `yieldsToTextInput`):
the page redraws as a field takes the keyboard,
and a redraw that found the page still active took the keys back.
Return in a typed number or line of words saves the row a turn later, once the field has written its last key.
A computer that refuses the read serves no such page, so the page says to update Infinitary there.
The Android app has no such page.

## Tests

- `src/shared/fork_wholeSettings.test.ts`: a value's fields, and a value rebuilt from them.
- `src/core/dispatcher/fork_wholeSettingsTable.test.ts`: the table against both lists and the rows of Settings, each choice's words, the requests a row may reach, and this page's table.
- `src/core/dispatcher/fork_wholeSettingsHandlers.test.ts`:
  the page and its changes through the whole core,
  each row's value against the computer's own,
  the question before a removal,
  the refusals,
  the terminal command and a connected program refused,
  and that no kept secret is served;
  then each row's own answer and question with the computer's requests stood in.
- `ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/fork_PhoneWholeSettingsTests.swift`:
  the page as the computer serves it (the same fixture the computer's schema test reads),
  the switch,
  what a row sends,
  a value the computer cannot tell and none saved,
  the computer's question and the yes,
  what a check found,
  a refusal,
  and Back.
- `ios/Infinitary/InfinitaryUITests/fork_PhoneJourney+WholeSettings.swift`,
  the phone check's `whole-settings` part on the iPhone:
  the row,
  a switch,
  a choice,
  a typed number,
  a refusal,
  the settings left out,
  a switch the computer cannot tell,
  none saved,
  a removal that asks first and goes only on the yes,
  a computer that serves no such page,
  a phone that may only read,
  the keys and the switch,
  against a real first mate, whose computer is given one draft automation for the journey to delete (`tests/helpers/fork_phoneWholeSettings.ts`).
