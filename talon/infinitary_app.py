# Talon's one definition of Infinitary's window: every Talon file for Infinitary
# matches it as `app: infinitary` (docs/talon-door.md, "Talon's side").
# Talon adds each declaration of an app to the others, so a person's own
# declaration of `infinitary` beside this one widens the match and breaks nothing.
from talon import Module

mod = Module()

# The release build's id, and the dev id that local and fork builds keep.
mod.apps.infinitary = r"""
os: mac
and app.bundle: /^com\.getinfinitary\.infinitary(\.dev)?$/
"""
# The executable names electron-builder.win.yml and electron-builder.linux.yml give.
mod.apps.infinitary = r"""
os: windows
and app.exe: /^infinitary\.exe$/i
"""
mod.apps.infinitary = r"""
os: linux
and app.name: /^infinitary$/i
"""
