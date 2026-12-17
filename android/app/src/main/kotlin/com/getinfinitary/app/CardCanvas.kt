package com.getinfinitary.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.getinfinitary.kit.PhoneCard
import com.getinfinitary.kit.PhoneMessages
import com.getinfinitary.kit.PhoneSession
import kotlinx.serialization.json.JsonElement

/**
 * A picture of a card's body opened on the card canvas (FORK-468, the iPhone's `CardCanvasCover`): the same body laid out at
 * the card's Mac width, with its words at the phone's width and its pictures at their own size, which the WebView's own
 * scroll and pinch pan, from the whole width of the page to four times. It is locked and shows `answers`. Done, Back or an Escape from a keyboard closes it
 * and hands `onClose` the block of the body the view rested on, or null when it never said, so the card scrolls there.
 */
@Composable
fun CardCanvasCover(card: PhoneCard, picture: Int, answers: JsonElement, session: PhoneSession, onClose: (Int?) -> Unit) {
    var block by remember { mutableStateOf<Int?>(null) }
    var body by remember { mutableStateOf<CardBody?>(null) }
    val colorTheme = LocalColorTheme.current
    val close = { onClose(body?.canvasBlock ?: block) }
    CardPartCover(
        title = PhoneMessages.`phoneMediaTitleCanvas`(),
        tag = "card-canvas",
        close = close,
        onExpand = {},
        onEscape = close,
        build = { context, dark, events, scope ->
            CardBody(context, card, dark, colorTheme, answers, events, scope, CardBody.assets(context, session), session, canvasAt = picture)
                .also { body = it }
        },
        release = { block = it.canvasBlock ?: block },
    )
}
