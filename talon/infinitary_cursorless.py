# Cursorless in Infinitary's window, set up as cursorless-talon's and the
# command client's VS Code contexts set it up in VS Code (docs/talon-door.md).
from talon import Context

ctx = Context()
ctx.matches = r"""
app: infinitary
"""
ctx.tags = ["user.cursorless", "user.command_client"]


@ctx.action_class("user")
class UserActions:
    def command_server_directory() -> str:
        # The folder the window makes is COMMAND_SERVER_NAME in
        # src/main/commandServer/commandServerIo.ts; the two change together.
        return "infinitary-command-server"
