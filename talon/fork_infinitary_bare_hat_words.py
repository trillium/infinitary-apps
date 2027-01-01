# What saying a hat alone asks of the window and does with its answer
# (docs/talon-door.md, "Saying a hat alone"). No talon import, so the
# repository's tests load this file as it is.


def rule_on(state) -> bool:
    """Whether a hat said alone is the window's to click: its file says the
    switch is on and no caret is in a text field."""
    return (
        isinstance(state, dict)
        and state.get("bareHatClick") is True
        and state.get("typing") is False
    )


def click_request(mark):
    """The door's infinitary.clickHat argument for a decorated symbol, as
    cursorless-talon's capture names it."""
    return {"target": {"type": "primitive", "mark": mark}}


def key_to_press(answer):
    """The key the words pressed before the rule existed, when the window says
    no control holds the word; None once the window pressed the control."""
    if isinstance(answer, dict):
        key = answer.get("type")
        if isinstance(key, str) and len(key) == 1:
            return key
    return None
