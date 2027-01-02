package com.getinfinitary.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.getinfinitary.kit.PhoneCardCanvas
import com.getinfinitary.kit.PhoneMessages

/**
 * Open card pictures on the canvas, this phone's own switch under Appearance (`PhoneCardCanvas`): on until a person turns
 * it off and never sent to the computer. Card bodies drawn after a change open a tapped picture as it says. The whole row
 * turns it, so a tap or Enter on its words does as the switch.
 */
@Composable
internal fun CardCanvasSwitch(device: String) {
    val palette = LocalPalette.current
    val saved = PreferencesSaved(LocalContext.current)
    var on by remember { mutableStateOf(PhoneCardCanvas.saved(saved)) }
    Spacer(Modifier.height(PhoneTheme.space2))
    Column(verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .toggleable(value = on, role = Role.Switch) { on = it; PhoneCardCanvas.save(it, saved) }
                .testTag("phone-card-canvas"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(PhoneMessages.`phoneCardCanvasSetting`(), style = PhoneFonts.headline, color = palette.text, modifier = Modifier.weight(1f))
            Switch(
                checked = on, onCheckedChange = null,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = palette.onAccent, checkedTrackColor = palette.accent,
                    uncheckedThumbColor = palette.secondary, uncheckedTrackColor = palette.panel, uncheckedBorderColor = palette.lineStrong,
                ),
            )
        }
        Text(PhoneMessages.`phoneCardCanvasSettingScope`(`device` = device), style = PhoneFonts.callout, color = palette.secondary)
    }
}
