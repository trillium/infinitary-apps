# The action behind talon/infinitary_pane_shapes.talon: sends the window the
# request `infinitary.swapPaneHats` with the shape's id (docs/talon-door.md).
from talon import Module, actions

mod = Module()

# The shapes the window's panes wear; PANE_SHAPES in src/shared/paneShapes.ts
# names the same ids, which tests/pane-shapes-talon.test.ts holds together.
PANE_SHAPES = ("fox", "curve", "bolt")


@mod.action_class
class Actions:
    def infinitary_swap_pane_hats(shape: str):
        """Swap the plain hats between Infinitary's card area and the pane that wears this shape"""
        # A shape no pane wears says nothing: a bare "eye" does nothing in cursorless-talon either.
        if shape in PANE_SHAPES:
            actions.user.private_cursorless_run_rpc_command_and_wait(
                "infinitary.swapPaneHats", shape
            )
