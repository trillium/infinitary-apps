# Written by node scripts/talon-keyboard.ts from the app's own command list and the Vim preset. Do not edit by hand.
# Fork only (docs/keyboard.md, "Talon voice commands"). Install: copy this file, infinitary.py and infinitary_app.py into ~/.talon/user/infinitary/.
#
# Every command here is scoped to the Infinitary app by the context above the dash, so none fires in another app.
# A key that works only when not typing is never sent, since Talon cannot see whether a text field has focus.
# Such a command opens command search and types its name for you to choose, so a search that did not open sends nothing.
# The movement commands (item left, item top and the like) press their own arrow, Home, End or page key where focus is instead.
# choice <number> presses the shown card's choice of that number, one to four; any other number presses nothing.
# Command search also finds a command by its English words, so the by-name commands work in any language the app is set to.
#
# Left out:
#   Cancel (cancel): Talon's own `escape` presses Escape, which cancels
#   Press the note's Done or Got it (cards.done): it takes no spoken words, so only a numbered choice answers a card by voice
#   End the card with none of its choices (cards.decline): it takes no spoken words, so only a numbered choice answers a card by voice
#   Make everything larger (size.larger): community's `zoom in` presses it
#   Make everything smaller (size.smaller): community's `zoom out` presses it
#   Return to the usual size (size.reset): community's `zoom reset` presses it
app: infinitary
os: mac
-
tag(): user.command_search

choice <number_small>:
    user.infinitary_card_choice(number_small)

message focus:
    key(cmd-l)

reply focus:
    key(shift-cmd-l)

body focus:
    user.command_search("Go to the card's body")

buttons focus:
    user.command_search("Go to the card's buttons")

region next:
    key(f6)

region previous:
    key(shift-f6)

region left:
    user.command_search("Go to the part of the window on the left")

region down:
    user.command_search("Go to the part of the window below")

region up:
    user.command_search("Go to the part of the window above")

region right:
    user.command_search("Go to the part of the window on the right")

item left:
    key(left)

item down:
    key(down)

item up:
    key(up)

item right:
    key(right)

item top:
    key(home)

item bottom:
    key(end)

item page up:
    key(pageup)

item page down:
    key(pagedown)

crew browse:
    key(shift-cmd-c)

computer previous:
    user.command_search("Previous work computers")

computer next:
    user.command_search("Next work computers")

project focus [<user.text>]:
    key(shift-cmd-p)
    sleep(200ms)
    insert(user.text or "")

project clear:
    user.command_search("Show all projects")

first mate switch:
    key(cmd-i)

card previous:
    key(shift-cmd-[)

card next:
    key(shift-cmd-])

card next new:
    key(alt-shift-cmd-])

card list toggle:
    key(shift-cmd-u)

view left:
    key(alt-cmd-left)

view right:
    key(alt-cmd-right)

card aside:
    key(shift-cmd-m)

card aside all:
    key(alt-shift-cmd-m)

card snooze:
    key(shift-cmd-s)

card snooze hour:
    user.command_search("Snooze card for 1 hour")

card snooze tonight:
    user.command_search("Snooze card until tonight")

card snooze tomorrow:
    user.command_search("Snooze card until tomorrow")

card full:
    user.command_search("Maximize or restore card")

card find [<user.text>]:
    key(cmd-f)
    sleep(200ms)
    insert(user.text or "")

match next:
    key(cmd-g)

match previous:
    key(shift-cmd-g)

card search:
    user.command_search("Find in this card or a task")

hat toggle:
    key(ctrl-alt-h)

hat mode:
    key(ctrl-cmd-h)

card cursor:
    user.command_search("Move a cursor in the card")

card select:
    user.command_search("Select words in the card")

revision next:
    user.command_search("Go to the next revised area")

question next:
    key(cmd-j)

question previous:
    key(shift-cmd-j)

question next open:
    user.command_search("Go to the next unanswered question")

card point:
    key(shift-cmd-a)

picture save:
    key(cmd-s)

thread toggle:
    user.command_search("Show or hide the card's thread")

thread new:
    user.command_search("Go to the thread's new messages")

sound toggle:
    user.command_search("Play or pause the card's sound")

tab info:
    user.command_search("Show Info")

tab cards:
    user.command_search("Show Cards")

tab files:
    user.command_search("Show Files")

tab activity:
    user.command_search("Show Activity")

tab crewmate:
    user.command_search("Show Crewmate")

browser control:
    user.command_search("Take or return browser control")

browser address [<user.text>]:
    key(alt-cmd-l)
    sleep(200ms)
    insert(user.text or "")

browser page:
    user.command_search("Go to the browser page")

card back:
    user.command_search("Back to the card")

task move computer:
    user.command_search("Move the task to another computer")

task close:
    user.command_search("Close the task as done")

tag edit:
    user.command_search("Edit the task's tags")

tab browser:
    user.command_search("Show Browser")

tab next:
    key(ctrl-tab)

tab previous:
    key(ctrl-shift-tab)

task find [<user.text>]:
    key(shift-cmd-f)
    sleep(200ms)
    insert(user.text or "")

board open:
    key(cmd-b)

board find:
    user.command_search("Find on task board")

board backlog:
    user.command_search("Show the backlog")

board done:
    user.command_search("Show done tasks")

board dropped:
    user.command_search("Show dropped tasks")

parts collapse:
    user.command_search("Collapse all parts")

parts expand:
    user.command_search("Expand all parts")

tag filter:
    user.command_search("Filter tasks by tag")

task group:
    user.command_search("Group tasks")

board tags:
    user.command_search("Show tasks by tag")

board move:
    user.command_search("Move the selected task")

knowledge open:
    user.command_search("Open Knowledge")

settings open:
    key(cmd-,)

settings keyboard:
    user.command_search("Open Keyboard settings")

panel arrange:
    user.command_search("Arrange panels")

update show:
    user.command_search("Show available update")

update later:
    user.command_search("Update later")

update now:
    user.command_search("Update now")

update check:
    user.command_search("Check for updates")

update home:
    user.command_search("Update the first mate's computer")

news show:
    user.command_search("Show what's new")

feedback send:
    user.command_search("Send feedback")

trail export:
    user.command_search("Export interaction trail")

conversation open:
    user.command_search("Open the conversation")

message revert:
    user.command_search("Revert your last message")

runbooks open:
    user.command_search("Open Runbooks")

runbooks folder:
    user.command_search("Open your runbooks folder")

usage open:
    user.command_search("Open Usage")

automation open:
    user.command_search("Open Automation")

integrations open:
    user.command_search("Open Integrations")

setup migrate:
    user.command_search("Migrate a kunchenguid/firstmate setup")

automation pause:
    user.command_search("Pause all automations")

music toggle:
    key(alt-cmd-p)

music choose:
    user.command_search("Choose ambient music")

crew group toggle:
    user.command_search("Group crew animation by project or by computer")

usage units:
    user.command_search("Switch Usage units")

wrapped open:
    user.command_search("Open Wrapped")

allowance check:
    user.command_search("Recheck allowance")

allowance reader:
    user.command_search("Set an allowance reader")

budget set:
    user.command_search("Set a spending budget")

model check:
    user.command_search("Check for new models")

card pick:
    user.command_search("Go to a card")

task jump:
    user.command_search("Go to a task")

panel jump:
    user.command_search("Go to a panel")
