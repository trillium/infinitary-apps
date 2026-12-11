# Written by node scripts/talon-keyboard.ts. Do not edit by hand. Fork only (docs/keyboard.md, "Talon voice commands").
from talon import Context, actions

ctx = Context()
ctx.matches = r"""
app.bundle: /^com\.getinfinitary\.infinitary(\.dev)?$/
os: mac
"""


@ctx.action_class("user")
class UserActions:
    def command_search(command: str = ""):
        actions.key("cmd-k")
        if command:
            actions.sleep("200ms")
            actions.insert(command)
