package com.getinfinitary.app

import android.content.Context
import android.webkit.WebView
import com.getinfinitary.kit.CardReadingPlan
import com.getinfinitary.kit.flag
import com.getinfinitary.kit.get
import com.getinfinitary.kit.list
import com.getinfinitary.kit.numeric
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonElement

/**
 * Reading a card aloud from its body (docs/android.md, "Reading a card aloud"): the frame's script
 * (`CardRead.generated.js`, from src/shared/readAloudFrame.ts), which the body starts in every frame as its document
 * starts, and the trusted page's part ([PAGE]) that carries what it says to native code as `read`. The frame says it is
 * there, answers an ask with the body's lines in drawn order, and names the line a tap landed in while reading is on
 * (`jump`). Its words and lines are the body's own, so each is bounded here before the reader takes it.
 */
internal class CardBodyRead(private val view: WebView, private val jump: (Int) -> Unit) {
    private var there = false
    private var asked = 0
    private val asks = mutableMapOf<Int, CompletableDeferred<List<CardReadingPlan.BodyLine>>>()

    /** What the frame said: it is there, a tap's line, or the lines an ask returned. */
    fun heard(read: JsonElement?) {
        if (read["hello"].flag) there = true
        read["jump"].numeric?.let { line -> if (line >= 0 && line < MAX_LINES) jump(line.toInt()) }
        val seq = read["seq"].numeric?.toInt() ?: return
        val lines = read["lines"].list.take(MAX_LINES).mapNotNull(CardReadingPlan.BodyLine::read)
        asks.remove(seq)?.complete(lines.map { it.copy(text = it.text.take(MAX_CHARS)) })
    }

    /** The drawn body's lines, or null when its frame never said it is there or did not answer in time. */
    suspend fun lines(): List<CardReadingPlan.BodyLine>? {
        if (!there) return null
        val seq = ++asked
        val answer = CompletableDeferred<List<CardReadingPlan.BodyLine>>()
        asks[seq] = answer
        view.evaluateJavascript("window.phoneCardRead&&window.phoneCardRead.ask($seq)", null)
        return withTimeoutOrNull(READ_MS) { answer.await() }.also { asks.remove(seq) }
    }

    /** Tells the frame whether this card's body is being read, so a tap on a line names it. */
    fun on(on: Boolean) {
        if (there) view.evaluateJavascript("window.phoneCardRead&&window.phoneCardRead.reading($on)", null)
    }

    companion object {
        /** A body answers its lines at once; one that loops or is gone leaves the reading to the title and choices. */
        private const val READ_MS = 3_000L
        private const val MAX_LINES = 2_000
        private const val MAX_CHARS = 20_000

        @Volatile private var script: String? = null

        /** The frame's script from the app's own copy, read once. */
        fun script(context: Context): String? = script ?: runCatching {
            context.assets.open("cards/CardRead.generated.js").use { it.readBytes().decodeToString() }
        }.getOrNull()?.also { script = it }

        /**
         * The trusted page's part: what the card's own frame posts as `cardRead` goes to native code as `read`, and
         * `window.phoneCardRead` asks the frame for its lines and tells it whether reading is on. One line, so the page it
         * joins keeps its own indentation.
         */
        val PAGE = "<script>(function(){function frame(){var f=document.querySelector(\"iframe\");return f&&f.contentWindow;}" +
            "addEventListener(\"message\",function(event){var f=frame();if(!f||event.source!==f)return;" +
            "var read=event.data&&event.data.cardRead;if(!read||typeof read!==\"object\")return;" +
            "window.webkit.messageHandlers.cardHost.postMessage({type:\"read\",read:read}).catch(function(){});});" +
            "window.phoneCardRead={ask:function(seq){var f=frame();if(f)f.postMessage({cardReadAsk:seq},\"*\");}," +
            "reading:function(on){var f=frame();if(f)f.postMessage({cardReading:on===true},\"*\");}};})();</script>"
    }
}
