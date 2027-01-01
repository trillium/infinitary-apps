# Saying one Cursorless hat alone clicks what it is on (docs/talon-door.md,
# "Saying a hat alone"). The tag that turns the rule on is set with the card
# button words, from the same file (talon/infinitary_buttons.py).
from talon import Module, actions, app

from .fork_infinitary_bare_hat_words import click_request, key_to_press

mod = Module()


@mod.action_class
class Actions:
    def infinitary_click_hat(mark: dict):
        """Click the control around a hat's word in Infinitary's window, or press its key"""
        try:
            answer = actions.user.run_rpc_command_get(
                "infinitary.clickHat", click_request(mark)
            )
        except Exception as error:
            app.notify("Infinitary", str(error))
            return
        key = key_to_press(answer)
        if key is not None:
            actions.key(key)
