# Written by node scripts/talon-keyboard.ts from the app's own command list and the Vim preset. Do not edit by hand.
# Fork only (docs/keyboard.md, "Talon voice commands"). Install: copy this file into ~/.talon/user/.
#
# A key that works only when not typing is never sent, since Talon cannot see whether a text field has focus.
# Such a command is said to command search instead, which runs it wherever focus is.
# Command search matches the app's words in its own language, so this file serves an app set to English.
#
# Left out:
#   Press the recommended choice (cards.choice-1): it presses a card's button, which a spoken word never does
#   Press the second choice (cards.choice-2): it presses a card's button, which a spoken word never does
#   Press the third choice (cards.choice-3): it presses a card's button, which a spoken word never does
#   Press the fourth choice (cards.choice-4): it presses a card's button, which a spoken word never does
#   Press the note's Done or Got it (cards.done): it presses a card's button, which a spoken word never does
#   End the card with none of its choices (cards.decline): it presses a card's button, which a spoken word never does
#   Take or return browser control (browser.control): its risk is not one a spoken word runs, and no key of it works while typing
#   Back to the card (browser.card): command search finds cards.minimize-all first for its name
#   Update later (updates.later): its risk is not one a spoken word runs, and no key of it works while typing
#   Update now (updates.now): its risk is not one a spoken word runs, and no key of it works while typing
#   Revert your last message (message.take-back): its risk is not one a spoken word runs, and no key of it works while typing
#   Pause all automations (automation.pause-all): its risk is not one a spoken word runs, and no key of it works while typing
#   Go to a card (cards.go-to): command search finds focus.card-reply first for its name
app.bundle: /^com\.getinfinitary\.infinitary(\.dev)?$/
os: mac
-

go to the main message:
    key(cmd-l)

go to the cards reply:
    key(shift-cmd-l)

go to the cards body:
    key(cmd-k)
    sleep(200ms)
    insert("Go to the card's body")
    key(enter)

go to the cards buttons:
    key(cmd-k)
    sleep(200ms)
    insert("Go to the card's buttons")
    key(enter)

go to the next part of the window:
    key(f6)

go to the previous part of the window:
    key(shift-f6)

go to the part of the window on the left:
    key(cmd-k)
    sleep(200ms)
    insert("Go to the part of the window on the left")
    key(enter)

go to the part of the window below:
    key(cmd-k)
    sleep(200ms)
    insert("Go to the part of the window below")
    key(enter)

go to the part of the window above:
    key(cmd-k)
    sleep(200ms)
    insert("Go to the part of the window above")
    key(enter)

go to the part of the window on the right:
    key(cmd-k)
    sleep(200ms)
    insert("Go to the part of the window on the right")
    key(enter)

move left:
    key(cmd-k)
    sleep(200ms)
    insert("Move left")
    key(enter)

move down:
    key(ctrl-n)

move up:
    key(ctrl-p)

move right:
    key(cmd-k)
    sleep(200ms)
    insert("Move right")
    key(enter)

move to the start:
    key(cmd-k)
    sleep(200ms)
    insert("Move to the start")
    key(enter)

move to the end:
    key(cmd-k)
    sleep(200ms)
    insert("Move to the end")
    key(enter)

move up a page:
    key(cmd-k)
    sleep(200ms)
    insert("Move up a page")
    key(enter)

move down a page:
    key(cmd-k)
    sleep(200ms)
    insert("Move down a page")
    key(enter)

cancel:
    key(ctrl-[)

browse crew:
    key(shift-cmd-c)

previous work computers:
    key(cmd-k)
    sleep(200ms)
    insert("Previous work computers")
    key(enter)

next work computers:
    key(cmd-k)
    sleep(200ms)
    insert("Next work computers")
    key(enter)

focus on a project:
    key(shift-cmd-p)

show all projects:
    key(cmd-k)
    sleep(200ms)
    insert("Show all projects")
    key(enter)

switch first mate:
    key(cmd-i)

show the previous card:
    key(shift-cmd-[)

show the next card:
    key(shift-cmd-])

show the next new card:
    key(alt-shift-cmd-])

switch between the card stack and the card list:
    key(shift-cmd-u)

show the view on the left:
    key(alt-cmd-left)

show the view on the right:
    key(alt-cmd-right)

put card aside:
    key(shift-cmd-m)

put every card aside or bring them back:
    key(alt-shift-cmd-m)

maximize or restore card:
    key(cmd-k)
    sleep(200ms)
    insert("Maximize or restore card")
    key(enter)

find in this card:
    key(cmd-f)

find next match:
    key(cmd-g)

find previous match:
    key(shift-cmd-g)

find in this card or a task:
    key(cmd-k)
    sleep(200ms)
    insert("Find in this card or a task")
    key(enter)

move a cursor in the card:
    key(cmd-k)
    sleep(200ms)
    insert("Move a cursor in the card")
    key(enter)

select words in the card:
    key(cmd-k)
    sleep(200ms)
    insert("Select words in the card")
    key(enter)

go to the next revised area:
    key(cmd-k)
    sleep(200ms)
    insert("Go to the next revised area")
    key(enter)

go to the next question:
    key(cmd-j)

go to the previous question:
    key(shift-cmd-j)

go to the next unanswered question:
    key(cmd-k)
    sleep(200ms)
    insert("Go to the next unanswered question")
    key(enter)

point at a part of the card:
    key(shift-cmd-a)

save what the viewer shows:
    key(cmd-s)

show or hide the cards thread:
    key(cmd-k)
    sleep(200ms)
    insert("Show or hide the card's thread")
    key(enter)

go to the threads new messages:
    key(cmd-k)
    sleep(200ms)
    insert("Go to the thread's new messages")
    key(enter)

play or pause the cards sound:
    key(cmd-k)
    sleep(200ms)
    insert("Play or pause the card's sound")
    key(enter)

show info:
    key(cmd-k)
    sleep(200ms)
    insert("Show Info")
    key(enter)

show cards:
    key(cmd-k)
    sleep(200ms)
    insert("Show Cards")
    key(enter)

show files:
    key(cmd-k)
    sleep(200ms)
    insert("Show Files")
    key(enter)

show activity:
    key(cmd-k)
    sleep(200ms)
    insert("Show Activity")
    key(enter)

show crewmate:
    key(cmd-k)
    sleep(200ms)
    insert("Show Crewmate")
    key(enter)

go to the browsers address:
    key(alt-cmd-l)

go to the browser page:
    key(cmd-k)
    sleep(200ms)
    insert("Go to the browser page")
    key(enter)

move the task to another computer:
    key(cmd-k)
    sleep(200ms)
    insert("Move the task to another computer")
    key(enter)

close the task as done:
    key(cmd-k)
    sleep(200ms)
    insert("Close the task as done")
    key(enter)

edit the tasks tags:
    key(cmd-k)
    sleep(200ms)
    insert("Edit the task's tags")
    key(enter)

show browser:
    key(cmd-k)
    sleep(200ms)
    insert("Show Browser")
    key(enter)

next tab:
    key(ctrl-tab)

previous tab:
    key(ctrl-shift-tab)

find a task:
    key(shift-cmd-f)

open task board:
    key(cmd-b)

find on task board:
    key(cmd-k)
    sleep(200ms)
    insert("Find on task board")
    key(enter)

show the backlog:
    key(cmd-k)
    sleep(200ms)
    insert("Show the backlog")
    key(enter)

show done tasks:
    key(cmd-k)
    sleep(200ms)
    insert("Show done tasks")
    key(enter)

show dropped tasks:
    key(cmd-k)
    sleep(200ms)
    insert("Show dropped tasks")
    key(enter)

collapse all parts:
    key(cmd-k)
    sleep(200ms)
    insert("Collapse all parts")
    key(enter)

expand all parts:
    key(cmd-k)
    sleep(200ms)
    insert("Expand all parts")
    key(enter)

filter tasks by tag:
    key(cmd-k)
    sleep(200ms)
    insert("Filter tasks by tag")
    key(enter)

group tasks:
    key(cmd-k)
    sleep(200ms)
    insert("Group tasks")
    key(enter)

show tasks by tag:
    key(cmd-k)
    sleep(200ms)
    insert("Show tasks by tag")
    key(enter)

move the selected task:
    key(cmd-k)
    sleep(200ms)
    insert("Move the selected task")
    key(enter)

open knowledge:
    key(cmd-k)
    sleep(200ms)
    insert("Open Knowledge")
    key(enter)

open settings:
    key(cmd-,)

open keyboard settings:
    key(cmd-k)
    sleep(200ms)
    insert("Open Keyboard settings")
    key(enter)

arrange panels:
    key(cmd-k)
    sleep(200ms)
    insert("Arrange panels")
    key(enter)

show available update:
    key(cmd-k)
    sleep(200ms)
    insert("Show available update")
    key(enter)

check for updates:
    key(cmd-k)
    sleep(200ms)
    insert("Check for updates")
    key(enter)

update the first mates computer:
    key(cmd-k)
    sleep(200ms)
    insert("Update the first mate's computer")
    key(enter)

show whats new:
    key(cmd-k)
    sleep(200ms)
    insert("Show what's new")
    key(enter)

send feedback:
    key(cmd-k)
    sleep(200ms)
    insert("Send feedback")
    key(enter)

open the conversation:
    key(cmd-k)
    sleep(200ms)
    insert("Open the conversation")
    key(enter)

open runbooks:
    key(cmd-k)
    sleep(200ms)
    insert("Open Runbooks")
    key(enter)

open your runbooks folder:
    key(cmd-k)
    sleep(200ms)
    insert("Open your runbooks folder")
    key(enter)

open usage:
    key(cmd-k)
    sleep(200ms)
    insert("Open Usage")
    key(enter)

open automation:
    key(cmd-k)
    sleep(200ms)
    insert("Open Automation")
    key(enter)

open integrations:
    key(cmd-k)
    sleep(200ms)
    insert("Open Integrations")
    key(enter)

migrate a kunchenguid firstmate setup:
    key(cmd-k)
    sleep(200ms)
    insert("Migrate a kunchenguid/firstmate setup")
    key(enter)

play or stop ambient music:
    key(alt-cmd-p)

choose ambient music:
    key(cmd-k)
    sleep(200ms)
    insert("Choose ambient music")
    key(enter)

group crew animation by project or by computer:
    key(cmd-k)
    sleep(200ms)
    insert("Group crew animation by project or by computer")
    key(enter)

switch usage units:
    key(cmd-k)
    sleep(200ms)
    insert("Switch Usage units")
    key(enter)

open wrapped:
    key(cmd-k)
    sleep(200ms)
    insert("Open Wrapped")
    key(enter)

recheck allowance:
    key(cmd-k)
    sleep(200ms)
    insert("Recheck allowance")
    key(enter)

set an allowance reader:
    key(cmd-k)
    sleep(200ms)
    insert("Set an allowance reader")
    key(enter)

set a spending budget:
    key(cmd-k)
    sleep(200ms)
    insert("Set a spending budget")
    key(enter)

check for new models:
    key(cmd-k)
    sleep(200ms)
    insert("Check for new models")
    key(enter)

make everything larger:
    key(cmd-=)

make everything smaller:
    key(cmd--)

return to the usual size:
    key(cmd-0)
