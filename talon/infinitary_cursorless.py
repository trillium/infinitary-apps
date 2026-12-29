# Cursorless in Infinitary's window, set up as cursorless-talon's and the
# command client's VS Code contexts set it up in VS Code (docs/talon-door.md).
from talon import Context, actions

ctx = Context()
ctx.matches = r"""
app: infinitary
"""
ctx.tags = ["user.cursorless", "user.command_client"]

# cursorless-talon's "cursorless cheat sheet" asks VS Code to write the page into
# a local file, then opens that file in a browser. Infinitary's window writes no
# file, so this more specific context asks the window instead, which opens the
# cheatsheet page saved in Settings, served over HTTP, in the browser
# (docs/talon-door.md).
cheatsheet_ctx = Context()
cheatsheet_ctx.matches = r"""
app: infinitary
tag: user.cursorless
"""


@cheatsheet_ctx.action_class("user")
class CheatsheetActions:
    def private_cursorless_cheat_sheet_show_html():
        actions.user.private_cursorless_run_rpc_command_and_wait(
            "cursorless.showCheatsheet", {"version": 1}
        )


@ctx.action_class("user")
class UserActions:
    def command_server_directory() -> str:
        # The folder the window makes is COMMAND_SERVER_NAME in
        # src/main/commandServer/commandServerIo.ts; the two change together.
        return "infinitary-command-server"
