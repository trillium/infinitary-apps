package com.getinfinitary.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import com.getinfinitary.kit.PhoneBoard
import com.getinfinitary.kit.PhoneCard
import com.getinfinitary.kit.PhoneMessages
import com.getinfinitary.kit.PhoneSession
import com.getinfinitary.kit.PhoneTaskKeyNames
import com.getinfinitary.kit.text

/**
 * This phone's Write task keys with project names (`PhoneAppearance.taskKeyNames`), which every window's look carries
 * (`PhoneLook`); on where no appearance is, as the switch ships.
 */
val LocalTaskKeyNames = compositionLocalOf { true }

/**
 * `key` as this phone draws it: with its project's name while the switch is on, so the card's bar and the record tell
 * the project apart without a press.
 */
@Composable
fun drawnTaskKey(key: String, board: PhoneBoard?): String = drawnTaskKey(key, board, LocalTaskKeyNames.current)

/** `text` with each key in it drawn as [drawnTaskKey] draws one, for words written around keys, such as the record's Waiting on banner. */
@Composable
fun drawnTaskKeys(text: String, board: PhoneBoard?): String =
    if (LocalTaskKeyNames.current && board != null) PhoneTaskKeyNames.drawnIn(text, PhoneTaskKeyNames.parts(board.projects)) else text

/** The same as [drawnTaskKey], outside composition, for a `derivedStateOf` that redraws only when the drawn key changes. */
fun drawnTaskKey(key: String, board: PhoneBoard?, named: Boolean): String =
    if (named && board != null) PhoneTaskKeyNames.drawn(key, PhoneTaskKeyNames.parts(board.projects)) else key

/**
 * The captain's choice for a long project name the card bar cuts, such as `firstmate-sh`, as the iPhone's
 * `PhoneCardProjectLine`: while the switch is on, the card's head names its task's project in full on a line of its own
 * under the bar, which wraps instead. Only its key's or its project's own change draws it again, never another task's
 * move.
 */
@Composable
fun CardProjectLine(session: PhoneSession, card: PhoneCard) {
    if (!LocalTaskKeyNames.current) return
    val board = session.taskBoard.collectAsState()
    val taskId = card.aboutTaskId
    val fallback = card.value["taskKey"].text
    val name by remember(taskId, fallback) {
        derivedStateOf<String?> {
            val shown = board.value ?: return@derivedStateOf null
            val key = taskId?.let { id -> shown.tasks.firstOrNull { it.id == id }?.key } ?: fallback
            key?.let { PhoneTaskKeyNames.projectName(it, shown.projects) }
        }
    }
    name?.let { project ->
        val label = PhoneMessages.`phoneRecordProject`()
        Text(project, style = PhoneFonts.caption, color = LocalPalette.current.secondary, modifier = Modifier.padding(bottom = PhoneTheme.space2)
            .semantics { contentDescription = label; stateDescription = project }.testTag("card-project"))
    }
}

/**
 * Settings, Appearance's Write task keys with project names, as the iPhone's: this phone's own switch, on until a person
 * turns it off, kept on this phone alone and never sent to the computer, whose own switch stays as it is. The whole row
 * turns it, so a tap or Enter on its words does as the switch.
 */
@Composable
fun TaskKeyNamesRow(appearance: PhoneAppearance) {
    val palette = LocalPalette.current
    val on by appearance.taskKeyNames.collectAsState()
    Spacer(Modifier.height(PhoneTheme.space2))
    Column(verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .toggleable(value = on, role = Role.Switch, onValueChange = appearance::taskKeyNames)
                .testTag("phone-task-key-names"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(PhoneMessages.`settingsAppearanceTaskKeyNames`(), style = PhoneFonts.headline, color = palette.text, modifier = Modifier.weight(1f))
            Switch(
                checked = on, onCheckedChange = null,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = palette.onAccent, checkedTrackColor = palette.accent,
                    uncheckedThumbColor = palette.secondary, uncheckedTrackColor = palette.panel, uncheckedBorderColor = palette.lineStrong,
                ),
            )
        }
        Text(PhoneMessages.`settingsAppearanceTaskKeyNamesDescription`(), style = PhoneFonts.callout, color = palette.secondary)
    }
}
