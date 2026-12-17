package com.getinfinitary.app

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.getinfinitary.kit.PhoneCard
import com.getinfinitary.kit.PhoneCardAssets
import com.getinfinitary.kit.PhoneCardPlace
import com.getinfinitary.kit.PhoneDraftSync
import com.getinfinitary.kit.PhoneJson
import com.getinfinitary.kit.PhoneMessages
import com.getinfinitary.kit.PhoneSession
import com.getinfinitary.kit.bool
import com.getinfinitary.kit.get
import com.getinfinitary.kit.list
import com.getinfinitary.kit.numeric
import com.getinfinitary.kit.text
import com.getinfinitary.kit.whole
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.security.MessageDigest
import java.util.Base64

/**
 * One card's body: the generated card runtime (`CardHost.generated.js`) in a sandboxed Android System WebView, the
 * iPhone's `CardWebView` on Android. The trusted page is the app's own; the card's HTML runs only inside its opaque
 * frame, which can reach neither this host nor the network. The page reaches native code through one message listener
 * that answers only the app's own origin and only its main frame. The card's pictures, fonts, recordings and data files
 * come from `assets`, the card's closed namespace read through the pinned connection, never from an arbitrary URL or path.
 *
 * With `covering`, the view is the cover of one of the body's parts, such as the architecture map (the iPhone's Card
 * diagram cover, INF-3881): the same body again, with no choices or draft, its part opened at `covering` and its frame
 * filling the view.
 *
 * With `canvasAt`, the view is the card canvas (FORK-468, the iPhone's `CardCanvasCover`): the same body laid out at the
 * card's Mac width, with its words at the phone's width and its pictures at their own size, opened at the nth picture of
 * the body. The WebView's own scroll and pinch pan it, from the page's whole width to four times, and the frame, a child
 * of the page that cannot see them, is told what is in view.
 */
// WebView.getScale is the only reading of the pinch that includes the screen density, which a canvas divides by.
@Suppress("DEPRECATION")
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor")
class CardBody(
    context: Context,
    private val card: PhoneCard,
    private val dark: Boolean,
    private var fill: JsonElement,
    private val events: Events,
    private val scope: CoroutineScope,
    private val assets: PhoneCardAssets,
    private val covering: PhoneCardPlace? = null,
    private val canvasAt: Int? = null,
) : WebView(context) {
    /** What the body tells the card around it. */
    interface Events {
        fun drawn(height: Int)
        fun answers(reading: JsonElement)
        fun draft(text: String)
        fun link(uri: Uri)
        fun notice(words: String)
        /** A picture, diagram, recording or proof log the captain pressed, as the page described it. */
        fun present(presentation: JsonElement)
        /** A sound clip the captain pressed Listen on, a minted clip's name this card's body names. */
        fun sound(clip: JsonElement)
        /** In a card, a part pressed to open live in its cover, where it stands; in a cover, where its part stands now. */
        fun expand(place: PhoneCardPlace)
        /** A press on the nth picture of the body, which opens the card canvas there. */
        fun canvas(picture: Int) {}
        /** Where the block a closed canvas rested on stands in the card's body, in points, answering `showBlock`. */
        fun canvasPlace(top: Double, height: Double) {}
        /** In a canvas, an Escape nothing in it used: the canvas leaves for its card. */
        fun canvasEscape() {}
        /** A choice the body's own button made; answers the computer's result, or throws its refusal. */
        suspend fun action(id: String, value: JsonElement): JsonElement
    }

    private val main = Handler(Looper.getMainLooper())
    private val pages = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context)).build()
    private var closed = false
    /** The asset and data reads in flight, which closing the body stops. */
    private val loading = SupervisorJob()
    private val reads = CoroutineScope(loading + Dispatchers.Main)
    private var mounted = false
    private var ready = false
    /** In a canvas, the block of the body its view last rested on, which closing hands back so the card scrolls there. */
    var canvasBlock: Int? = null
        private set
    /** The page's size in points as the frame last reported it, and the place of it the frame asked the view to move to. */
    private var canvasPage: Pair<Int, Int>? = null
    private var canvasWanted: Pair<Double, Double>? = null
    private var canvasSending = false

    init {
        settings.javaScriptEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.domStorageEnabled = false
        // A canvas zooms with the pinch alone, with no on-screen controls; a card's own body never zooms.
        settings.setSupportZoom(canvasAt != null)
        settings.builtInZoomControls = canvasAt != null
        settings.displayZoomControls = false
        settings.useWideViewPort = canvasAt != null
        settings.setGeolocationEnabled(false)
        settings.mediaPlaybackRequiresUserGesture = true
        setBackgroundColor(android.graphics.Color.TRANSPARENT)
        // The card's own scroller is the only one: the view is always as tall as its body, or a cover's frame fills it.
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        overScrollMode = OVER_SCROLL_NEVER
        webViewClient = Client()
        check(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) { "This System WebView cannot host a card" }
        WebViewCompat.addWebMessageListener(this, BRIDGE, setOf(ORIGIN)) { _, message, _, isMainFrame, reply ->
            // The opaque frame never reaches native code, even if a WebView gave it the listener.
            if (isMainFrame) receive(message, reply)
        }
        loadDataWithBaseURL("$ORIGIN/card/", page(canvasAt != null), "text/html", "utf-8", null)
    }

    override fun onScrollChanged(left: Int, top: Int, oldLeft: Int, oldTop: Int) {
        super.onScrollChanged(left, top, oldLeft, oldTop)
        sendCanvasView()
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        super.onSizeChanged(width, height, oldWidth, oldHeight)
        sendCanvasView()
    }

    override fun onTouchEvent(event: android.view.MotionEvent): Boolean {
        // A finger on the view takes over from a move the frame asked for.
        if (canvasAt != null && event.actionMasked == android.view.MotionEvent.ACTION_DOWN) canvasWanted = null
        return super.onTouchEvent(event)
    }

    /** What the page magnification is: 1 is the page at its own layout, whatever the screen's density. */
    private fun pageScale(): Double = (scale / resources.displayMetrics.density).toDouble().coerceAtLeast(0.01)

    /**
     * Tells the frame the rectangle of its page in view, in the frame's own points, and the zoom. A burst of moves while a
     * finger drags goes as one message a turn of the main queue.
     */
    private fun sendCanvasView() {
        if (canvasAt == null || !mounted || closed || canvasSending || width <= 0 || height <= 0) return
        canvasSending = true
        main.post {
            canvasSending = false
            if (closed) return@post
            val zoom = scale.toDouble().coerceAtLeast(0.01)
            val seen = PhoneJson.obj(
                "left" to JsonPrimitive(maxOf(0.0, scrollX / zoom)), "top" to JsonPrimitive(maxOf(0.0, scrollY / zoom)),
                "width" to JsonPrimitive(width / zoom), "height" to JsonPrimitive(height / zoom), "scale" to JsonPrimitive(pageScale()),
            )
            evaluateJavascript("window.phoneCard?.canvasVisible(${PhoneJson.write(seen)})", null)
        }
    }

    /** Moves the view to the place the frame asked for, once the page has grown to hold it; a finger since then drops it. */
    private fun applyCanvasScroll(tries: Int = 0) {
        val wanted = canvasWanted ?: return
        if (canvasAt == null || closed) return
        val zoom = scale.toDouble().coerceAtLeast(0.01)
        scrollTo((wanted.first * zoom).toInt(), (wanted.second * zoom).toInt())
        val page = canvasPage
        val grown = page != null && contentHeight >= page.second - 1 && computeHorizontalScrollRange() >= page.first * zoom - 1
        if (grown || tries >= 40) { if (grown) canvasWanted = null; return }
        main.postDelayed({ applyCanvasScroll(tries + 1) }, 50)
    }

    /**
     * Asks where the nth block of the body stands in the card's own frame, so the card scrolls there once its canvas closes:
     * the answer comes back as `canvasPlace`, in points.
     */
    fun showBlock(block: Int) {
        if (closed || canvasAt != null || !mounted) return
        evaluateJavascript("window.phoneCard.canvasPlace($block)", null)
    }

    fun close() {
        closed = true
        loading.cancel()
        main.removeCallbacksAndMessages(null)
        stopLoading()
        destroy()
    }

    /** Lets the card's draft go of this body; set by whoever attached it. */
    var detach: (() -> Unit)? = null

    /**
     * Puts another screen's answers in the body: true once the body is ready and took them. Before then the body starts
     * with them, merged by name into the fill it mounts with, and false asks the draft to keep them for the next body too.
     */
    fun fill(answers: JsonElement): Boolean {
        if (closed || card.isPast) return false
        if (!ready) fill = JsonArray(PhoneDraftSync.withDraftAnswers(fill.list, answers.list))
        if (!mounted) return false
        // Before it is ready the page takes the whole fill, the mount's answers with every one that arrived since.
        evaluateJavascript("window.phoneCard?.fill(${PhoneJson.write(if (ready) answers else fill)})", null)
        return ready
    }

    private fun mount() {
        val effects = card.actions.filter { it["effect"] != null && it["effect"] !is JsonNull }.mapNotNull { it["id"].text }.toSet()
        val actions = card.actions.mapNotNull { it["id"].text }.filter { it !in effects }
        val fields = mutableMapOf<String, JsonElement>(
            "body" to JsonPrimitive(card.body),
            "theme" to JsonPrimitive(if (dark) "dark" else "light"),
            "textScale" to JsonPrimitive(resources.configuration.fontScale.toDouble()),
            "language" to JsonPrimitive(resources.configuration.locales[0].toLanguageTag()),
            // A cover answers nothing, but its part's own buttons, Fit among them, stay pressable: read-only locks them all.
            "readOnly" to JsonPrimitive(covering == null && canvasAt == null && card.isPast),
            "fill" to fill,
            "actions" to JsonArray((if (card.isPast || covering != null || canvasAt != null) emptyList() else actions).map(::JsonPrimitive)),
            "width" to (card.value["width"]?.takeUnless { it is JsonNull } ?: JsonPrimitive("wide")),
            "keys" to JsonArray(emptyList()),
        )
        if (canvasAt != null) fields["canvas"] = PhoneJson.obj(
            "at" to PhoneJson.obj("picture" to JsonPrimitive(canvasAt)), "past" to JsonPrimitive(card.isPast),
        )
        else if (covering == null) fields["canvasable"] = JsonPrimitive(true)
        if (covering == null && canvasAt == null) {
            val facts = mutableMapOf<String, JsonElement>("actions" to JsonArray(card.actions))
            for (key in listOf("reviewTaskId", "risk")) card.value[key]?.takeUnless { it is JsonNull }?.let { facts[key] = it }
            fields["card"] = JsonObject(facts)
            fields["marks"] = card.value["changes"]["marks"]?.takeUnless { it is JsonNull } ?: JsonArray(emptyList())
        } else if (covering != null) fields["expanded"] = covering.json
        evaluateJavascript("window.phoneCard.mount(${PhoneJson.write(JsonObject(fields))})", null)
        mounted = true
    }

    /** Where the part stood when its cover closed, so the card's own part goes there too. */
    fun handBack(place: PhoneCardPlace) {
        if (closed || covering != null || !mounted) return
        evaluateJavascript("window.phoneCard.expanded(${place.index}, ${PhoneJson.write(JsonPrimitive(place.state))})", null)
    }

    private fun receive(message: WebMessageCompat, reply: JavaScriptReplyProxy) {
        if (closed) return
        val asked = runCatching { PhoneJson.parse(message.data ?: return) }.getOrNull() ?: return
        val id = asked["id"].numeric ?: return
        val payload = asked["message"]
        fun answer(value: JsonElement?, error: String? = null) {
            if (closed) return
            val fields = mutableMapOf<String, JsonElement>("id" to JsonPrimitive(id), "ok" to JsonPrimitive(error == null))
            if (error == null) fields["value"] = value ?: JsonPrimitive(true) else fields["error"] = JsonPrimitive(error)
            reply.postMessage(PhoneJson.write(JsonObject(fields)))
        }
        when (payload["type"].text) {
            "hash" -> {
                val scripts = payload["scripts"].list.mapNotNull { it.text }
                if (scripts.sumOf { it.toByteArray(Charsets.UTF_8).size } > 262_144) return answer(null, PhoneMessages.`phoneCardWebTooLarge`())
                val digest = { text: String -> "sha256-" + Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))) }
                answer(JsonArray(scripts.map { JsonPrimitive(digest(it)) }))
            }
            "answers" -> { payload["reading"]?.let(events::answers); answer(null) }
            "drawn" -> {
                val height = (payload["height"].numeric ?: 48.0).coerceIn(48.0, 100_000.0)
                events.drawn(height.toInt())
                answer(null)
            }
            "link" -> {
                // The page checked the address against the Mac's own rule; this checks the scheme once more before it leaves.
                val uri = payload["href"].text?.let(Uri::parse)
                if (uri == null || uri.scheme?.lowercase() !in setOf("https", "http")) return answer(null, PhoneMessages.`phoneCardWebLinkRefused`())
                events.link(uri); answer(null)
            }
            "draft" -> {
                val text = payload["text"].text
                if (text.isNullOrEmpty()) return answer(null, PhoneMessages.`phoneCardWebCannotDo`())
                events.draft(text); answer(null)
            }
            "action" -> {
                val action = payload["id"].text
                val known = card.actions.any { it["id"].text == action && (it["effect"] == null || it["effect"] is JsonNull) }
                if (card.isPast || covering != null || canvasAt != null || action == null || !known) return answer(null, PhoneMessages.`phoneCardWebFooterOnly`())
                scope.launch {
                    try { answer(events.action(action, payload["value"] ?: JsonNull)) } catch (error: Exception) {
                        if (error is kotlinx.coroutines.CancellationException) throw error
                        answer(null, error.message ?: PhoneMessages.`phoneCardWebCannotDo`())
                    }
                }
            }
            "mac-only" -> { events.notice(PhoneMessages.`phoneCardsDoThisOn`(`computer` = PhoneMessages.`phoneJoinYourComputer`())); answer(null) }
            "ready" -> { ready = true; answer(null) }
            "image", "demo", "log" -> { payload?.let(events::present); answer(null) }
            "sound" -> {
                // The page checked the clip is one this card's body names; this checks it is a minted clip's name once more.
                val src = payload["src"].text
                if (card.isPast || covering != null || canvasAt != null || src == null || !SOUND.matches(src)) return answer(null, PhoneMessages.`phoneCardWebCannotDo`())
                payload?.let(events::sound); answer(null)
            }
            "expand" -> {
                // The part's place is its own small JSON: a card opens its cover there, a cover keeps it for its close.
                val place = PhoneCardPlace.of(payload) ?: return answer(null, PhoneMessages.`phoneCardWebCannotDo`())
                events.expand(place); answer(null)
            }
            "canvas" -> {
                // The page chose a press on a picture of the body to open the card canvas; only a card's own body may.
                val picture = payload["at"]["picture"].whole?.takeIf { it >= 0 }
                if (covering != null || canvasAt != null || picture == null) return answer(null, PhoneMessages.`phoneCardWebCannotDo`())
                events.canvas(picture); answer(null)
            }
            "canvas-view" -> {
                if (canvasAt == null) return answer(null, PhoneMessages.`phoneCardWebCannotDo`())
                payload["block"].whole?.takeIf { it >= 0 }?.let { canvasBlock = it }
                val width = payload["width"].whole
                val height = payload["height"].whole
                if (width != null && height != null) canvasPage = width to height
                applyCanvasScroll(); sendCanvasView(); answer(null)
            }
            "canvas-scroll" -> {
                val left = payload["left"].numeric
                val top = payload["top"].numeric
                if (canvasAt == null || left == null || top == null) return answer(null, PhoneMessages.`phoneCardWebCannotDo`())
                canvasWanted = left to top; applyCanvasScroll(); answer(null)
            }
            "canvas-place" -> {
                val top = payload["top"].numeric
                val height = payload["height"].numeric
                if (covering != null || canvasAt != null || top == null || height == null) return answer(null, PhoneMessages.`phoneCardWebCannotDo`())
                events.canvasPlace(top, height); answer(null)
            }
            "canvas-escape" -> {
                if (canvasAt == null) return answer(null, PhoneMessages.`phoneCardWebCannotDo`())
                events.canvasEscape(); answer(null)
            }
            "data" -> {
                // The page checked the body names the file; `assets` checks it is a minted data file's name once more.
                val name = payload["name"].text ?: return answer(null, PhoneMessages.`phoneCardWebNoDataFile`())
                reads.launch {
                    try { answer(JsonPrimitive(assets.data(name))) } catch (error: Exception) {
                        if (error is CancellationException) throw error
                        answer(null, error.message ?: PhoneMessages.`phoneCardWebDataUnreadable`())
                    }
                }
            }
            "pong", "mounted", "questioned", "annotation-idle", "point-exit" -> answer(null)
            // Live reads and notes on a card arrive with the screens that show them.
            else -> answer(null, PhoneMessages.`phoneCardWebCannotDo`())
        }
    }

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url
            // The trusted page itself reaches here as the data URL loadDataWithBaseURL makes of it; answering it with
            // the 404 below would leave every body on WebView's error page. Navigations away are refused below.
            if (request.isForMainFrame && url.scheme == "data") return null
            // The design system's fonts from the app's own copy, and the card's pictures, typefaces and recordings from
            // the computer, by their minted names alone (the frame's CSP allows images and fonts from this scheme).
            if (url.scheme == "app-frame" && request.method == "GET") served(url.toString(), assets, loading)?.let { return it }
            if (url.scheme == "https" && url.host == Uri.parse(ORIGIN).host) pages.shouldInterceptRequest(url)?.let { return it }
            // Nothing else loads: no network, no path and no address outside the card's namespace.
            return notFound()
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

        override fun onPageFinished(view: WebView, url: String) { if (!closed) mount() }

        override fun onScaleChanged(view: WebView, oldScale: Float, newScale: Float) {
            super.onScaleChanged(view, oldScale, newScale)
            sendCanvasView()
        }
    }

    companion object {
        const val ORIGIN = "https://appassets.androidplatform.net"
        private val SOUND = Regex("^app-frame://media/[A-Za-z0-9_-]{1,64}-[0-9a-f]{32}\\.(m4a|mp3|wav)$")

        /**
         * An address in `assets`' namespace, on one of `hosts` where they are named, read on the main thread where the
         * session lives while the WebView thread that asked waits for it; cancelling `job` stops the wait. A read waits
         * while the computer is out of reach, as the iPhone's does, so a card drawn before its pictures could be read
         * still shows them once the computer answers. Null for any other address.
         */
        fun served(address: String, assets: PhoneCardAssets, job: Job, hosts: Set<String>? = null): WebResourceResponse? {
            val (host, _) = PhoneCardAssets.served(address) ?: return null
            if ((hosts != null && host !in hosts) || Looper.myLooper() == Looper.getMainLooper()) return null
            val asset = runCatching { runBlocking { withContext(job + Dispatchers.Main) { assets.load(address) } } }.getOrNull() ?: return null
            // WebView writes the type and length from the response itself; naming them here too sends each twice.
            val headers = mapOf("Access-Control-Allow-Origin" to "*", "X-Content-Type-Options" to "nosniff")
            return WebResourceResponse(asset.contentType, null, 200, "OK", headers, ByteArrayInputStream(asset.bytes))
        }

        fun notFound() = WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

        /** A card's assets as the app reads them: its fonts from the app's own copy, the rest from the computer. */
        fun assets(context: Context, session: PhoneSession) = PhoneCardAssets(
            read = session::readCardFile,
            font = { name -> runCatching { context.assets.open("cards/$name").use { it.readBytes() } }.getOrNull() },
        )

        /** Whether this phone's System WebView can carry the page's messages; one from before 2020 cannot. */
        val supported: Boolean get() = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
        private const val BRIDGE = "cardHostAndroid"

        /**
         * The trusted page: the same parent the iPhone loads, with the bridge's shim before the runtime. The runtime asks
         * `window.webkit.messageHandlers.cardHost` as on the iPhone, and the shim carries each ask to this host and back.
         */
        private fun page(canvas: Boolean) = """
            <!doctype html><html><head><meta name="viewport" content="${if (canvas) "width=device-width, initial-scale=1, minimum-scale=0.1, maximum-scale=4, user-scalable=yes" else "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"}">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' $ORIGIN/assets/cards/; style-src 'unsafe-inline'; frame-src about:; img-src data: app-frame:; font-src app-frame:; base-uri 'none'; form-action 'none'">
            <style>html,body{margin:0;padding:0;background:transparent}iframe{width:100%;border:0}</style>
            <script>(function(){var port=window.$BRIDGE;var asks=new Map();var next=0;
            port.onmessage=function(event){var answer=JSON.parse(event.data);var ask=asks.get(answer.id);if(!ask)return;asks.delete(answer.id);
            if(answer.ok)ask.resolve(answer.value);else ask.reject(new Error(answer.error));};
            window.webkit={messageHandlers:{cardHost:{postMessage:function(message){return new Promise(function(resolve,reject){
            var id=++next;asks.set(id,{resolve:resolve,reject:reject});port.postMessage(JSON.stringify({id:id,message:message}));});}}}};})();</script>
            <script src="$ORIGIN/assets/cards/CardHost.generated.js"></script></head><body></body></html>
        """.trimIndent()
    }
}
