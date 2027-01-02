package com.getinfinitary.app

import android.app.Application
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.getinfinitary.kit.PhoneRequest
import com.getinfinitary.kit.PhoneSession
import com.getinfinitary.kit.StandInComputer
import com.getinfinitary.kit.get
import com.getinfinitary.kit.list
import com.getinfinitary.kit.text
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** "The pin on a task's record" (docs/android.md): the record's pin against a computer whose answer is the test's to say. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class RecordPinTest : PhoneScreenFixture() {
    private val board = StandInComputer.recorded("PhoneTaskList.generated.json")["readings"].list
        .single { it["name"].text == "several projects" }["board"]!!
    private val task = board["tasks"].list.first { it["waitingCardId"].text == null && it["parentId"].text == null }
    /** What the computer answers now; a test changes it as the computer's own task changes. */
    private val served = mutableMapOf(PhoneRequest.`board`.raw to board, PhoneRequest.`detail`.raw to task)
    private val computer = StandInComputer(served)

    private fun answers(ok: Boolean, text: String? = null): JsonElement =
        JsonObject(listOfNotNull("ok" to JsonPrimitive(ok), text?.let { "text" to JsonPrimitive(it) }).toMap())

    /** The key as the record's head writes it, such as `infinitary-2902` for INF-2902, which the pin speaks as the Mac's pin does. */
    private fun shownKey(): String = compose.onNode(hasTestTag("task-record-key") and hasAnyAncestor(hasTestTag("task-record")))
        .fetchSemanticsNode().config[SemanticsProperties.Text].joinToString("") { it.text }

    private fun openRecord(): PhoneSession {
        val session = inReach(computer)
        compose.onNodeWithTag("tab-tasks").performClick()
        compose.onNodeWithTag("task-${task["id"].text}").performClick()
        until { computer.answer(); showing("task-record-title") }
        return session
    }

    @Test fun thePinFillsAtTheTapAndStaysFilledOnceTheComputerHoldsIt() {
        served[PhoneRequest.`pin`.raw] = answers(ok = true)
        openRecord()
        compose.onNodeWithTag("record-pin").assertContentDescriptionEquals("Pin ${shownKey()}").assertIsNotSelected()
        picture("task-record-pin")

        compose.onNodeWithTag("record-pin").performClick()
        compose.onNodeWithTag("record-pin").assertContentDescriptionEquals("Unpin ${shownKey()}").assertIsSelected()
        until { asked(computer, PhoneRequest.`pin`).isNotEmpty() }
        assertEquals(listOf(task["id"], JsonPrimitive(true)), asked(computer, PhoneRequest.`pin`).single()["args"].list)

        served[PhoneRequest.`detail`.raw] = JsonObject(task.jsonObject + ("pinnedAt" to JsonPrimitive(1_000)))
        val reads = asked(computer, PhoneRequest.`detail`).size
        until { computer.answer(); asked(computer, PhoneRequest.`detail`).size > reads + 1 }
        compose.onNodeWithTag("record-pin").assertContentDescriptionEquals("Unpin ${shownKey()}").assertIsSelected()
        picture("task-record-pinned")
    }

    @Test fun aRefusedPinGoesBackAndSaysWhy() {
        val why = "This task changed on your computer. Look at it again."
        served[PhoneRequest.`pin`.raw] = answers(ok = false, text = why)
        openRecord()
        compose.onNodeWithTag("record-pin").performClick()
        until { computer.answer(); showing("task-problem") }
        compose.onNodeWithTag("task-problem").assertTextEquals(why)
        compose.onNodeWithTag("record-pin").assertContentDescriptionEquals("Pin ${shownKey()}").assertIsNotSelected()
    }

    @Test fun itsSwitchTakesItOffAnOpenRecordAndBringsItBack() {
        val saved = PreferencesSaved(context)
        assertTrue("A fresh install shows the pin", RecordPinChoice.saved(saved))
        openRecord()
        assertTrue(showing("record-pin"))
        val title = compose.onNode(hasTestTag("task-record-title") and hasAnyAncestor(hasTestTag("task-record")))
        val pin = compose.onNodeWithTag("record-pin").fetchSemanticsNode().boundsInRoot
        assertTrue("The pin sits above the title", pin.center.y < title.fetchSemanticsNode().boundsInRoot.top)

        RecordPinChoice.save(false, saved)
        until { !showing("record-pin") }
        assertFalse("Off is kept on the phone", RecordPinChoice.saved(PreferencesSaved(context)))
        picture("task-record-pin-off")
        RecordPinChoice.save(true, saved)
        until { showing("record-pin") }
    }
}
