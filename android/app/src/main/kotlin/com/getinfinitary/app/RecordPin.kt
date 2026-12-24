package com.getinfinitary.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.FlowRowScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.VectorPath
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.getinfinitary.kit.PhoneAnswer
import com.getinfinitary.kit.PhoneMessages
import com.getinfinitary.kit.PhoneRequest
import com.getinfinitary.kit.PhoneRowMoveWords
import com.getinfinitary.kit.PhoneSaved
import com.getinfinitary.kit.PhoneSession
import com.getinfinitary.kit.PhoneTask
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive

/**
 * Whether a task's record shows its pin (docs/android.md, "The pin on a task's record"): this phone's own choice, on
 * until a person turns it off and never sent to the computer.
 */
internal object RecordPinChoice {
    const val KEY = "phone-record-pin"
    // On a wide window Settings opens over a record that stays drawn, so a save draws every reader again.
    private var saves by mutableIntStateOf(0)

    fun saved(saved: PhoneSaved): Boolean = saved.read(KEY) != "false"

    fun save(on: Boolean, saved: PhoneSaved) {
        saved.write(KEY, if (on) null else "false")
        saves++
    }

    @Composable
    fun shown(): Boolean {
        val context = LocalContext.current
        return remember(context, saves) { saved(PreferencesSaved(context)) }
    }
}

/** The Mac's `PinGlyph` on a pinned task: the row menu's outline with its body filled. */
private val filledPin: ImageVector by lazy {
    ImageVector.Builder("pin-filled", 24.dp, 24.dp, 24f, 24f).apply {
        for (path in PhoneIcons.pin.root.filterIsInstance<VectorPath>()) addPath(
            pathData = path.pathData, fill = SolidColor(Color.Black), stroke = path.stroke, strokeLineWidth = path.strokeLineWidth,
            strokeLineCap = path.strokeLineCap, strokeLineJoin = path.strokeLineJoin,
        )
    }.build()
}

private val TOUCH = 48.dp
private val GLYPH = 18.dp
/** The status pill's height at the usual font size: the pin adds no height to the row, only its touch room around it. */
private val PILL = 24.dp

/**
 * The record's top row with the Mac record's pin at its end (`RecordPaneChrome`): outlined on a task that is not pinned,
 * filled on one that is, whatever the task's state. `answered` hears the computer's answer, null once it took the change
 * and else why it refused; the pin keeps what was asked until it returns, so the record reads itself again in there and
 * the glyph never flips back between the two.
 */
@Composable
internal fun RecordPinRow(
    task: PhoneTask, shownKey: String, session: PhoneSession, canChange: Boolean, answered: suspend (refusal: String?) -> Unit,
    content: @Composable FlowRowScope.() -> Unit,
) {
    val shown = RecordPinChoice.shown() && task.key.isNotEmpty()
    // The record scrolls from the row's top and cuts what is drawn above it, so the pin's touch room gets its own there.
    Row(Modifier.padding(top = if (shown) (TOUCH - PILL) / 2 else 0.dp), verticalAlignment = Alignment.CenterVertically) {
        FlowRow(
            Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp),
            content = content,
        )
        if (shown) RecordPin(task, shownKey, session, canChange, answered)
    }
}

@Composable
private fun RecordPin(task: PhoneTask, shownKey: String, session: PhoneSession, canChange: Boolean, answered: suspend (refusal: String?) -> Unit) {
    val palette = LocalPalette.current
    val scope = rememberCoroutineScope()
    var asked by remember(task.id) { mutableStateOf<Boolean?>(null) }
    val pinned = asked ?: (task.pinnedAt != null)
    fun press() {
        if (asked != null || !canChange) return
        val pin = !pinned
        asked = pin
        scope.launch {
            val refused = PhoneMessages.`phoneTaskChangeRefused`(`computer` = session.mac.value.name)
            val refusal = try {
                val answer = PhoneAnswer.read(session.change(PhoneRequest.`pin`, listOf(JsonPrimitive(task.id), JsonPrimitive(pin))))
                if (answer.ok) null else answer.text ?: refused
            } catch (error: CancellationException) { throw error } catch (error: Exception) { error.message ?: refused }
            if (refusal != null) asked = null
            answered(refusal)
            asked = null
        }
    }
    IconButton(
        onClick = ::press, enabled = canChange,
        // The touch room reaches past the row's height and the column's edge, so the glyph ends where the title's lines do.
        modifier = Modifier.layout { measurable, constraints ->
            val button = measurable.measure(constraints.copy(minWidth = 0, minHeight = 0, maxHeight = TOUCH.roundToPx()))
            val height = PILL.roundToPx()
            layout(button.width - ((TOUCH - GLYPH) / 2).roundToPx(), height) { button.placeRelative(0, (height - button.height) / 2) }
        }.size(TOUCH).testTag("record-pin").semantics {
            contentDescription = "${if (pinned) PhoneRowMoveWords.unpin else PhoneRowMoveWords.pin} $shownKey"
            selected = pinned
        },
    ) {
        Icon(
            if (pinned) filledPin else PhoneIcons.pin, contentDescription = null, modifier = Modifier.size(GLYPH),
            tint = (if (pinned) palette.text else palette.muted).copy(alpha = if (canChange) 1f else 0.4f),
        )
    }
}

/**
 * The record pin's own switch under Settings, Appearance. Off takes the pin off the record and leaves Pin in a Tasks
 * row's long press. The whole row turns it, so a tap or Enter on its words does as the switch.
 */
@Composable
internal fun RecordPinSwitch(device: String) {
    val palette = LocalPalette.current
    val context = LocalContext.current
    val on = RecordPinChoice.shown()
    Spacer(Modifier.height(PhoneTheme.space2))
    Column(verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .toggleable(value = on, role = Role.Switch) { RecordPinChoice.save(it, PreferencesSaved(context)) }
                .testTag("phone-record-pin"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(PhoneMessages.`phoneRecordPinSetting`(), style = PhoneFonts.headline, color = palette.text, modifier = Modifier.weight(1f))
            Switch(
                checked = on, onCheckedChange = null,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = palette.onAccent, checkedTrackColor = palette.accent,
                    uncheckedThumbColor = palette.secondary, uncheckedTrackColor = palette.panel, uncheckedBorderColor = palette.lineStrong,
                ),
            )
        }
        Text(PhoneMessages.`phoneRecordPinSettingScope`(`device` = device), style = PhoneFonts.callout, color = palette.secondary)
    }
}
