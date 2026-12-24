# The words that press a card's button, read from the file the window writes
# (docs/talon-door.md, "Saying a button's label"). No talon import, so the
# repository's tests load this file as it is.
import json
import re

# The file's name is TALON_STATE_FILE in src/main/commandServer/talonState.ts;
# the two change together.
STATE_FILE = "talon-state.json"

# What one spoken word types when Talon's lists cannot be read: a button named
# one of these would take the key away, so it has no words of its own.
DEFAULT_KEY_WORDS = frozenset(
    """
    air bat cap drum each fine gust harp sit jury crunch look made near odd pit
    quench red sun trap urge vest whale plex yank zip
    zero one two three four five six seven eight nine
    dot point period comma colon semicolon quote apostrophe dash minus hyphen
    slash backslash question exclamation star asterisk hash pound percent caret
    amper ampersand pipe plus equals underscore dollar tilde grave brick paren
    square brace angle
    """.split()
)

_ONES = (
    "zero one two three four five six seven eight nine ten eleven twelve "
    "thirteen fourteen fifteen sixteen seventeen eighteen nineteen"
).split()
_TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()
_WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*|\d+|&|%|\+")
_SIGNS = {"&": "and", "%": "percent", "+": "plus"}


def _number_words(number: int) -> str:
    if number < 20:
        return _ONES[number]
    if number < 100:
        tens, ones = divmod(number, 10)
        return _TENS[tens - 2] + (f" {_ONES[ones]}" if ones else "")
    for size, name in ((1000, "thousand"), (100, "hundred")):
        if number >= size:
            many, rest = divmod(number, size)
            tail = f" {_number_words(rest)}" if rest else ""
            return f"{_number_words(many)} {name}{tail}"
    raise ValueError(number)


def spoken_form(label: str):
    """The whole label as words to say, or None when it cannot be said whole."""
    words = []
    for token in _WORD.findall(label):
        if token.isdigit():
            number = int(token)
            if number > 999_999:
                return None
            words.append(_number_words(number))
        else:
            words.append(_SIGNS.get(token, token.lower().replace("’", "'")))
    return " ".join(words) or None


def card_entries(state, key_words=DEFAULT_KEY_WORDS) -> dict:
    """
    The Talon list for one state: each button's whole spoken label, and the
    short words the window gives it, with the card, version and button it
    stands for as the value, so a press names what was shown when the words
    were matched and never a card drawn since.
    """
    if not isinstance(state, dict) or state.get("cardButtonWords") is not True:
        return {}
    card, version = state.get("card"), state.get("version")
    if not isinstance(card, str) or not isinstance(version, str):
        return {}
    said, short = {}, {}
    for button in state.get("buttons") or []:
        for text, found in [(button["label"], said)] + [
            (word, short) for word in button.get("say") or []
        ]:
            form = spoken_form(text)
            if form is None or (" " not in form and form in key_words):
                continue
            found.setdefault(form, []).append(button)
    # A button's own label comes first; short words two buttons claim name neither.
    for form, buttons in short.items():
        if form not in said and len(buttons) == 1:
            said[form] = buttons
    entries = {}
    for form, buttons in said.items():
        # Buttons that read the same are sent on, so the window refuses them by
        # name; two different labels that only sound the same have no words.
        if len({button["label"].casefold() for button in buttons}) > 1:
            continue
        entries[form] = json.dumps(
            {"card": card, "version": version, "button": buttons[0]["id"]}
        )
    return entries
