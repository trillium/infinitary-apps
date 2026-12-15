package com.getinfinitary.app

import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import com.getinfinitary.kit.PhoneCard
import com.getinfinitary.kit.PhoneMessages
import com.getinfinitary.kit.PhoneSession
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement

/**
 * A picture of a card's body opened on the card canvas (FORK-468, the iPhone's `CardCanvasCover`): the same body laid out at
 * the card's Mac width, with its words at the phone's width and its pictures at their own size, which the WebView's own
 * scroll and pinch pan, from the whole width of the page to four times. Done, Back or an Escape from a keyboard closes it
 * and hands `onClose` the block of the body the view rested on, or null when it never said, so the card scrolls there.
 */
@Composable
fun CardCanvasCover(card: PhoneCard, picture: Int, session: PhoneSession, onClose: (Int?) -> Unit) {
    val palette = LocalPalette.current
    val dark = LocalDark.current
    val scope = rememberCoroutineScope()
    var block by remember { mutableStateOf<Int?>(null) }
    var body by remember { mutableStateOf<CardBody?>(null) }
    val close = { onClose(body?.canvasBlock ?: block) }
    Dialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect { window?.let { WindowCompat.getInsetsController(it, it.decorView).isAppearanceLightStatusBars = !dark } }
        Column(Modifier.fillMaxSize().background(palette.background).safeDrawingPadding().then(escapeOrBackCloses(close)).testTag("card-canvas-cover")) {
            ViewerHead(PhoneMessages.`phoneMediaTitleCanvas`(), close)
            AndroidView(
                modifier = Modifier.weight(1f).fillMaxWidth().testTag("card-canvas")
                    .semantics { contentDescription = PhoneMessages.`phoneMediaCanvasLabel`() },
                factory = { context ->
                    // The canvas hears only where it rests and when to close; it has no choices, draft, sound or viewer of its own.
                    val events = object : CardBody.Events {
                        override fun drawn(height: Int) {}
                        override fun answers(reading: JsonElement) {}
                        override fun draft(text: String) {}
                        override fun link(uri: android.net.Uri) {}
                        override fun notice(words: String) {}
                        override fun present(presentation: JsonElement) {}
                        override fun sound(clip: JsonElement) {}
                        override fun expand(stands: com.getinfinitary.kit.PhoneCardPlace) {}
                        override fun canvasEscape() { close() }
                        override suspend fun action(id: String, value: JsonElement): JsonElement = throw IllegalStateException()
                    }
                    CardBody(context, card, dark, JsonArray(emptyList()), events, scope, CardBody.assets(context, session), canvasAt = picture)
                        // The page grows to the whole canvas inside the view, which pans it.
                        .apply { layoutParams = ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT); body = this }
                },
                onRelease = { block = it.canvasBlock ?: block; it.close() },
            )
        }
    }
}
