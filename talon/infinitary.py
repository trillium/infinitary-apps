# Written by node scripts/talon-keyboard.ts. Do not edit by hand. Fork only (docs/keyboard.md, "Talon voice commands").
from talon import Context, Module, actions

mod = Module()

ctx = Context()
ctx.matches = r"""
app.bundle: /^com\.getinfinitary\.infinitary(\.dev)?$/
os: mac
"""


@mod.action_class
class Actions:
    def infinitary_choose(number: int):
        "Press the shown card's numbered choice, from one to four"


@ctx.action_class("user")
class UserActions:
    def infinitary_choose(number: int):
        keys = {1: "cmd-1", 2: "cmd-2", 3: "cmd-3", 4: "cmd-4"}
        if number in keys:
            actions.key(keys[number])

    def command_search(command: str = ""):
        actions.key("cmd-k")
        if command:
            actions.sleep("200ms")
            actions.insert(command)
