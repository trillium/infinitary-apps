# Written by node scripts/talon-keyboard.ts. Do not edit by hand. Fork only (docs/keyboard.md, "Talon voice commands").
from talon import Context, actions

ctx = Context()
ctx.matches = r"""
app.bundle: /^com\.getinfinitary\.infinitary(\.dev)?$/
os: mac
"""


@ctx.action_class("user")
class UserActions:
    def choose(number_small: int):
        keys = {1: "cmd-1", 2: "cmd-2", 3: "cmd-3", 4: "cmd-4"}
        if number_small in keys:
            actions.key(keys[number_small])

    def command_search(command: str = ""):
        actions.key("cmd-k")
        if command:
            actions.sleep("200ms")
            actions.insert(command)
