# Run a window command on any screen, with a target

`inf:window:run` takes a third optional word, the screen it is for (`here`, a computer's name, `iphone`, `phone:<name>` or `browser`), and a fourth, the target a go-to command goes to (a card's id, a task's key or a panel's id).
The second word, `true` to bring a window to the front (`window-run-front.md`), then fronts the window of the computer the run goes to, or the window serving the page for `browser`.
`inf:window:commands` takes the same screen as an optional word, and each row it lists carries the keys the screen gives the command and what a `--target` for it names.
The result of a run that did not happen may say why: `unknown` for an id or target no screen has, `closed` for a screen that has no live connection.
`inf:keyboard:run-asked` names a run's target in its ask, and a window that lists this change answers a run for any catalog command; a window without it is not asked for a target, and never asked for a screen it does not serve. A phone is asked by `window-run-phone` instead.
`infinitary-axi window run` and the connector's `window_run` and `window_commands` send them; an older home refuses a request with the extra words, so the words are sent only when a caller names them.
`inf:window:run` takes a fifth optional word, a dry run: the window says which card button a press command would press, and presses nothing, so a connected program can press it as `choose` does; a window ask may carry five words for it.

A connected service's abilities may hold `commands`, which allows `window_commands` and `window_run`.
A view whose hello does not list the change reads the services without `commands`, and a window whose home's welcome does not list it offers no `commands` tick.
