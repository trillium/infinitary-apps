# Saying a button label of the card in front presses it (docs/talon-door.md,
# "Saying a button's label").
import json
import os
import stat
import tempfile

from talon import Context, Module, actions, app, cron, fs, registry

from .fork_infinitary_bare_hat_words import rule_on
from .infinitary_card_words import DEFAULT_KEY_WORDS, STATE_FILE, card_entries

mod = Module()
mod.tag(
    "infinitary_card_buttons",
    desc="Infinitary's card in front has buttons that their labels press",
)
mod.tag(
    "infinitary_bare_hat",
    desc="A Cursorless hat said alone clicks what it names in Infinitary's window",
)
mod.list("infinitary_card_button", desc="A button of Infinitary's card in front")

ctx = Context()
ctx.matches = r"""
app: infinitary
"""


def _folder() -> str:
    # communicationDir in src/main/commandServer/commandServerIo.ts.
    uid = getattr(os, "getuid", None)
    name = "infinitary-command-server" + (f"-{uid()}" if uid else "")
    return os.path.join(tempfile.gettempdir(), name)


def _state(folder: str):
    try:
        found = os.lstat(folder)
        # A folder another user could write in could put any words in this list.
        if hasattr(os, "getuid") and (
            not stat.S_ISDIR(found.st_mode)
            or found.st_uid != os.getuid()
            or found.st_mode & 0o022
        ):
            return None
        with open(os.path.join(folder, STATE_FILE), encoding="utf-8") as file:
            return json.load(file)
    except (OSError, ValueError):
        return None


def _key_words() -> set:
    words = set()
    lists = ("letter", "number_key", "symbol_key", "punctuation", "special_key", "arrow_key")
    for name in (f"user.{one}" for one in lists):
        for declared in registry.lists.get(name, []):
            words.update(declared)
    return words | DEFAULT_KEY_WORDS


def _refresh():
    state = _state(_folder())
    entries = card_entries(state, _key_words())
    ctx.lists["user.infinitary_card_button"] = entries
    # The same file turns on a hat said alone (talon/fork_infinitary_bare_hat.talon).
    ctx.tags = (["user.infinitary_card_buttons"] if entries else []) + (
        ["user.infinitary_bare_hat"] if rule_on(state) else []
    )


def _changed(path, flags):
    if os.path.basename(path) == STATE_FILE:
        _refresh()


_watched = None


def _watch():
    # The app makes the folder when a window starts, and the system may clear
    # its temp folder, so the watch is put on again whenever the folder returns.
    global _watched
    try:
        found = os.stat(_folder()).st_ino
    except OSError:
        found = None
    if found == _watched:
        return
    if _watched is not None:
        try:
            fs.unwatch(_folder(), _changed)
        except OSError:
            pass
    _watched = None
    if found is not None:
        fs.watch(_folder(), _changed)
        _watched = found
    _refresh()


app.register("ready", _watch)
cron.interval("2s", _watch)


@mod.action_class
class Actions:
    def infinitary_press_card_button(button: str):
        """Press the named button of Infinitary's card in front"""
        try:
            actions.user.run_rpc_command_and_wait(
                "infinitary.pressCardButton", json.loads(button)
            )
        except Exception as error:
            app.notify("Infinitary", str(error))
