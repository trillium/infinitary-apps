# Saying one Cursorless hat alone clicks what it is on (docs/talon-door.md,
# "Saying a hat alone").
from talon import Context, Module, actions, app

from .fork_infinitary_bare_hat_words import click_request, key_to_press, rule_on
from .infinitary_buttons import STATE_LISTENERS

mod = Module()
mod.tag(
    "infinitary_bare_hat",
    desc="A Cursorless hat said alone clicks what it names in Infinitary's window",
)

ctx = Context()
ctx.matches = r"""
app: infinitary
"""


def _on_state(state):
    ctx.tags = ["user.infinitary_bare_hat"] if rule_on(state) else []


STATE_LISTENERS.append(_on_state)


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
