package com.getinfinitary.app.journeys

import androidx.test.uiautomator.By

/**
 * "The pin on a task's record" (docs/android.md): the `talk-tasks` part's steps for the record's pin and its switch, what
 * the iPhone's `PhoneJourney+RecordPin` checks. The row's long press runs between the two, so it is checked with the
 * switch off.
 */
abstract class RecordPinJourney : TalkJourney() {
    /** A fresh install shows the pin; its switch takes it off the record, and off is kept across a launch. */
    protected fun turnRecordPinOff(id: String) {
        openRecord(id)
        requireVisible(PIN, "the record's pin, on until a person turns it off")
        closeRecord()
        turnRecordPin(on = false)
        relaunch()
        tab("tasks")
        openRecord(id)
        fact("With its switch off the record shows no pin, a launch later too") { requireAbsent(PIN, "The record still shows its pin") }
        picture("task-record-pin-off")
        closeRecord()
    }

    /**
     * Turned on again, the pin pins and unpins open work and a Done task as the Mac record's does, the computer's own
     * task says so, and a refusal gives the pin back and says why.
     */
    protected fun pinFromRecord(work: String, done: String) {
        turnRecordPin(on = true)
        openRecord(work)
        pressRecordPin(work, pictured = true)
        fact("The computer holds the task pinned") {
            val task = home("talk-state", method = "GET").getJSONObject("task")
            requireThat(task.optDouble("pinnedAt", 0.0) > 0, "It read ${task.opt("pinnedAt")}")
        }
        closeRecord()
        requireListedOncePinned(work)
        picture("tasks-pinned-from-record")
        openRecord(work)
        pressRecordPin(work)
        // The pin drops a press until the record has read the computer's answer, and it looks the same before and after, so
        // the refused press starts from a record opened once the computer's own list shows the change.
        closeRecord()
        requireThat(waitForGone(PINNED), "Pinned stayed after Unpin")
        openRecord(work)
        val key = wordsIn(requireVisible(By.res("task-record-key"), "the record's key"))
        requirePin(pinned = false, key, "Opened again after Unpin")
        home("refuse-next-change", body = """{"channel":"inf:task:pin","words":"$PIN_REFUSAL"}""")
        tap(PIN)
        // Not a fact: a refusal this press never met would refuse the next pin instead.
        requireWords(By.res("task-problem"), PIN_REFUSAL, "Why the pin was refused")
        fact("A refused pin reads as the computer holds the task") { requirePin(pinned = false, key, "Refused") }
        picture("task-record-pin-refused")
        closeRecord()
        requireThat(waitForGone(PINNED), "Pinned came back after a refusal")

        openRecord(done)
        pressRecordPin(done)
        closeRecord()
        requireListedOncePinned(done)
        openRecord(done)
        pressRecordPin(done)
        closeRecord()
        requireThat(waitForGone(PINNED), "Pinned stayed after unpinning the Done task")
        requireVisible(By.res("task-$done"), "Unpinned, it lists under Done again")
    }

    /**
     * One press, read from the pin's name and its selected state, which turn at the tap while the computer still holds the
     * change and stay so once it answered.
     */
    private fun pressRecordPin(id: String, pictured: Boolean = false) {
        requireVisible(PIN, "the record's pin")
        val key = wordsIn(requireVisible(By.res("task-record-key"), "the record's key"))
        val pinning = pinWords() == "Pin $key"
        requirePin(pinned = !pinning, key, "Before the press")
        if (pictured) appearances("task-record-pin", PIN, "the record's pin")
        home("hold-card-action", body = """{"channel":"inf:task:pin"}""")
        tap(PIN)
        home("card-action-held")
        requirePin(pinned = pinning, key, "At the tap, before the computer answers")
        home("release-card-action")
        val sent = writes(home("talk-state", method = "GET")).last { it.getString("channel") == "inf:task:pin" }.getJSONArray("args")
        fact("The record's pin is the Mac's own change") {
            requireThat(sent.getString(0) == id && sent.getBoolean(1) == pinning, "It sent $sent")
        }
        requirePin(pinned = pinning, key, "Once the computer answered")
        if (pictured) appearances("task-record-pinned", PIN, "the record's filled pin")
    }

    private fun pinWords(): String = device.findObject(PIN)?.contentDescription.orEmpty()

    private fun requirePin(pinned: Boolean, key: String, moment: String) {
        val words = "${if (pinned) "Unpin" else "Pin"} $key"
        requireSoon("$moment the pin never read \"$words\"") {
            // Compose tells Android a tab is selected but any other selected control, this button too, is checked.
            device.findObject(PIN)?.let { it.contentDescription == words && (it.isSelected || it.isChecked) == pinned } == true
        }
    }

    private fun requireListedOncePinned(id: String) {
        val pinned = requireVisible(PINNED, "Pinned after the record's pin")
        val row = requireVisible(By.res("task-$id"), "the pinned row")
        val backlog = requireVisible(By.res("group-backlog"), "Backlog below Pinned")
        fact("Pinned sits above every group, with the row under it once") {
            requireThat(pinned.visibleBounds.top < row.visibleBounds.top && row.visibleBounds.top < backlog.visibleBounds.top,
                "Pinned at ${pinned.visibleBounds}, the row at ${row.visibleBounds}, Backlog at ${backlog.visibleBounds}")
            requireThat(count(By.res("task-$id")) == 1, "The pinned row lists ${count(By.res("task-$id"))} times")
        }
    }

    private fun openRecord(id: String) {
        if (waitFor(By.res("task-$id"), ROW_MS) == null) tap(By.res("group-backlog"))
        tap(By.res("task-$id"))
        requireVisible(By.res("task-record-key"), "the record of task-$id")
    }

    private fun closeRecord() {
        tap(By.res("record-back"))
        requireThat(waitForGone(By.res("task-record-key")), "The record stayed open")
    }

    private fun turnRecordPin(on: Boolean) {
        tap(By.res("settings-button"))
        showThisPhoneSide()
        tapSettingsRow("settings-appearance")
        val switch = By.res("phone-record-pin")
        val shown = settingsReveal(switch, "the record pin's switch")
        fact("The switch reads the choice kept on this phone") { requireThat(shown.isChecked == !on, "It read ${shown.isChecked} before turning ${if (on) "on" else "off"}") }
        shown.tapWhenStill()
        requireSoon("The switch never turned ${if (on) "on" else "off"}") { device.findObject(switch)?.isChecked == on }
        picture(if (on) "record-pin-settings-on" else "record-pin-settings-off")
        repeat(3) { if (exists(By.res("settings-sheet"))) back() }
        requireThat(waitForGone(By.res("settings-sheet")), "Settings stayed open")
    }

    private companion object {
        val PIN = By.res("record-pin")
        val PINNED = By.res("group-pinned")
        /** A relaunch brings the list back with its groups folded or not, so the row is waited for before Backlog is opened. */
        const val ROW_MS = 5_000L
        const val PIN_REFUSAL = "This task changed on your computer. Look at it again."
    }
}
