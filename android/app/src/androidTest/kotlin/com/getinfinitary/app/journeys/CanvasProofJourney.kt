package com.getinfinitary.app.journeys

import android.graphics.Bitmap
import android.graphics.Rect
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Base64
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.getinfinitary.app.HomeScreen
import com.getinfinitary.app.PhoneHome
import com.getinfinitary.app.PhoneLook
import com.getinfinitary.app.ResourceWords
import com.getinfinitary.kit.JoinedMac
import com.getinfinitary.kit.PhoneCardRequest
import com.getinfinitary.kit.PhoneContract
import com.getinfinitary.kit.PhoneJson
import com.getinfinitary.kit.PhoneRequest
import com.getinfinitary.kit.PhoneSession
import com.getinfinitary.kit.PhoneSocket
import com.getinfinitary.kit.PhoneSocketEnded
import com.getinfinitary.kit.PhoneWords
import com.getinfinitary.kit.get
import com.getinfinitary.kit.text
import com.getinfinitary.kit.whole
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayOutputStream
import kotlin.concurrent.thread

/** Throwaway live proof of the card canvas on an emulator (FORK-468's plan), with an invented card. */
@RunWith(AndroidJUnit4::class)
class CanvasProofJourney {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val automation = instrumentation.uiAutomation

    private val pictureName = "p-" + "a".repeat(32) + ".png"

    private fun str(value: String) = JsonPrimitive(value)

    private fun card(): JsonElement {
        val lines = (1..24).joinToString("") { "<p>Harbour log line $it. The tide held and the north entrance stayed clear.</p>" }
        val body = "<p>The survey is ready.</p><img src=\"app-frame://images/$pictureName\" alt=\"Blue harbour survey\">" +
            "<fieldset data-inf-options-only><legend>Which basin?</legend>" +
            "<label><input type=\"radio\" required name=\"basin\" value=\"north\"> North Basin</label>" +
            "<label><input type=\"radio\" required name=\"basin\" value=\"south\"> South Basin</label></fieldset>" +
            "<fieldset data-inf-options-only><legend>Which light? (optional)</legend>" +
            "<label><input type=\"radio\" name=\"light\" value=\"green\" data-inf-recommended> Green light</label>" +
            "<label><input type=\"radio\" name=\"light\" value=\"red\"> Red light</label></fieldset>" + lines
        return PhoneJson.obj(
            "id" to str("c-proof"), "title" to str("Read the harbour chart"), "author" to str("firstmate"), "body" to str(body),
            "actions" to JsonArray(listOf(PhoneJson.obj("id" to str("keep"), "label" to str("Keep this chart"), "default" to JsonPrimitive(true)))),
            "lifecycleId" to str("life-proof-1"), "offerId" to str("offer-proof-1"),
        )
    }

    private fun png(): String {
        val bitmap = Bitmap.createBitmap(240, 120, Bitmap.Config.ARGB_8888)
        for (x in 0 until 240) for (y in 0 until 120) {
            bitmap.setPixel(x, y, if (x < 120) android.graphics.Color.rgb(30, 150, 190) else android.graphics.Color.rgb(40 + y, 70, 110))
        }
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    /** The computer's end of the connection: it answers each read as it arrives and counts as heard. */
    private inner class Computer : PhoneSocket {
        private val inbox = Channel<String>(Channel.UNLIMITED)
        private val sent = mutableListOf<JsonObject>()
        @Volatile var closed = false
        @Volatile override var pongs = 0
        override var closeCode: Int? = null
        private var answered = 0

        override fun send(text: String) {
            if (closed) throw PhoneSocketEnded(null)
            synchronized(sent) { sent += PhoneJson.parse(text) as JsonObject }
        }

        override suspend fun receive(): String = inbox.receiveCatching().getOrNull() ?: throw PhoneSocketEnded(closeCode)

        override fun cancel(code: Int) { closed = true; inbox.close() }

        private fun frame(vararg fields: Pair<String, JsonElement>) { inbox.trySend(PhoneJson.write(JsonObject(fields.toMap()))) }

        fun welcome() = frame(
            "t" to str("welcome"), "epoch" to str("e1"), "seq" to JsonPrimitive(0), "catchUp" to str("reload"), "access" to str("full"),
            "name" to str("Studio"), "protocolVersion" to JsonPrimitive(PhoneContract.version),
            "changes" to JsonArray(listOf(str(PhoneContract.catchUpShown))), "laterChanges" to JsonArray(emptyList()),
        )

        fun answer(picture: String) {
            pongs++
            val reads = synchronized(sent) { sent.filter { it["t"].text == "invoke" } }
            for (read in reads.drop(answered)) {
                val value: JsonElement = when (read["channel"].text) {
                    PhoneContract.cards -> JsonArray(listOf(card()))
                    PhoneContract.feed -> JsonArray(emptyList())
                    PhoneRequest.`board`.raw -> PhoneJson.obj("tasks" to JsonArray(emptyList()))
                    PhoneRequest.`firstRun`.raw -> PhoneJson.obj("done" to JsonPrimitive(true))
                    PhoneCardRequest.`picture`.raw -> PhoneJson.obj("data" to str(picture), "contentType" to str("image/png"))
                    else -> JsonNull
                }
                frame("t" to str("result"), "id" to JsonPrimitive(read["id"].whole), "ok" to JsonPrimitive(true), "value" to value)
            }
            answered = reads.size
        }
    }

    private fun shell(command: String) {
        ParcelFileDescriptor.AutoCloseInputStream(automation.executeShellCommand(command)).use { it.readBytes() }
    }

    private fun shot(name: String) {
        SystemClock.sleep(700)
        shell("screencap -p /sdcard/canvas-shots/$name.png")
    }

    private fun nodes(): List<AccessibilityNodeInfo> {
        val found = mutableListOf<AccessibilityNodeInfo>()
        fun walk(node: AccessibilityNodeInfo?) {
            if (node == null) return
            found += node
            for (index in 0 until node.childCount) walk(node.getChild(index))
        }
        walk(automation.rootInActiveWindow)
        return found
    }

    private fun words(node: AccessibilityNodeInfo) = listOfNotNull(node.text, node.contentDescription).joinToString(" ").trim()

    private fun find(label: String): AccessibilityNodeInfo? = nodes().firstOrNull { words(it) == label && it.isVisibleToUser }

    private fun bounds(node: AccessibilityNodeInfo) = Rect().also { node.getBoundsInScreen(it) }

    private fun dump() = nodes().joinToString("\n") {
        "${it.className} '${words(it)}' checkable=${it.isCheckable} checked=${it.isChecked} visible=${it.isVisibleToUser} ${bounds(it)}"
    }

    private fun await(what: String, timeout: Long = 30_000, condition: () -> Boolean) {
        val end = SystemClock.uptimeMillis() + timeout
        while (SystemClock.uptimeMillis() < end) {
            if (condition()) return
            SystemClock.sleep(200)
        }
        shot("failed")
        throw AssertionError("$what\n${dump()}")
    }

    private fun label(label: String): AccessibilityNodeInfo {
        await("No '$label' on screen") { find(label) != null }
        return find(label)!!
    }

    private fun send(event: MotionEvent) {
        event.source = InputDevice.SOURCE_TOUCHSCREEN
        automation.injectInputEvent(event, true)
        event.recycle()
    }

    private fun tap(x: Float, y: Float) {
        val down = SystemClock.uptimeMillis()
        send(MotionEvent.obtain(down, down, MotionEvent.ACTION_DOWN, x, y, 0))
        SystemClock.sleep(60)
        send(MotionEvent.obtain(down, SystemClock.uptimeMillis(), MotionEvent.ACTION_UP, x, y, 0))
        SystemClock.sleep(600)
    }

    private fun tap(label: String): Unit = bounds(label(label)).let { tap(it.exactCenterX(), it.exactCenterY()) }

    private fun swipe(fromX: Float, fromY: Float, toX: Float, toY: Float) {
        val down = SystemClock.uptimeMillis()
        send(MotionEvent.obtain(down, down, MotionEvent.ACTION_DOWN, fromX, fromY, 0))
        for (step in 1..20) {
            SystemClock.sleep(20)
            send(MotionEvent.obtain(down, SystemClock.uptimeMillis(), MotionEvent.ACTION_MOVE, fromX + (toX - fromX) * step / 20, fromY + (toY - fromY) * step / 20, 0))
        }
        // Rest before lifting, so the lift flings nothing.
        SystemClock.sleep(300)
        send(MotionEvent.obtain(down, SystemClock.uptimeMillis(), MotionEvent.ACTION_UP, toX, toY, 0))
        SystemClock.sleep(600)
    }

    /** Two fingers level about the middle of the screen, from `from` apart to `to` apart. */
    private fun pinch(from: Float, to: Float) {
        val metrics = instrumentation.targetContext.resources.displayMetrics
        val x = metrics.widthPixels / 2f
        val y = metrics.heightPixels / 2f
        val properties = Array(2) { MotionEvent.PointerProperties().apply { id = it; toolType = MotionEvent.TOOL_TYPE_FINGER } }
        fun at(gap: Float) = Array(2) { index ->
            MotionEvent.PointerCoords().apply { this.x = x + (if (index == 0) -gap / 2 else gap / 2); this.y = y; pressure = 1f; size = 1f }
        }
        val down = SystemClock.uptimeMillis()
        fun event(action: Int, count: Int, gap: Float) =
            send(MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, count, properties, at(gap), 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0))
        event(MotionEvent.ACTION_DOWN, 1, from)
        event(MotionEvent.ACTION_POINTER_DOWN or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), 2, from)
        for (step in 1..20) { SystemClock.sleep(20); event(MotionEvent.ACTION_MOVE, 2, from + (to - from) * step / 20) }
        SystemClock.sleep(300)
        event(MotionEvent.ACTION_POINTER_UP or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), 2, to)
        event(MotionEvent.ACTION_UP, 1, to)
        SystemClock.sleep(800)
    }

    /** The radios drawn whole enough to read: a node scrolled out keeps a flat rectangle and still says it is visible. */
    private fun radios(): List<AccessibilityNodeInfo> {
        val height = instrumentation.targetContext.resources.displayMetrics.heightPixels
        return nodes().filter {
            it.className == "android.widget.RadioButton" && it.isVisibleToUser && bounds(it).height() > 10 &&
                bounds(it).top > height * 0.15 && bounds(it).bottom < height * 0.9
        }
    }

    /**
     * Whether each radio shows its dot, read from its centre's own pixel: this emulator's WebView reports no radio as
     * checkable. In the light canvas a locked checked dot is about 207 bright and an empty circle about 244.
     */
    private fun checks(): List<Boolean> {
        val radios = radios()
        SystemClock.sleep(700)
        val screen = automation.takeScreenshot()
        return radios.map {
            val at = bounds(it)
            val pixel = screen.getPixel(at.centerX(), at.centerY())
            (android.graphics.Color.red(pixel) + android.graphics.Color.green(pixel) + android.graphics.Color.blue(pixel)) / 3 < 225
        }
    }

    private fun run(steps: (Float, Float) -> Unit) {
        shell("mkdir -p /sdcard/canvas-shots")
        val computer = Computer()
        val picture = png()
        val scope = MainScope()
        var pumping = true
        ActivityScenario.launch(ComponentActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                PhoneWords.source = ResourceWords(activity.resources, activity.packageName)
                val session = PhoneSession(JoinedMac(listOf("192.168.1.20:47623"), "a".repeat(43), "phone-1", "Studio"), { computer }, scope, "1.0.0")
                activity.setContent { PhoneLook(dark = false) { HomeScreen(PhoneHome(activity.applicationContext, scope, "1.0.0"), session) } }
                session.start()
            }
            computer.welcome()
            val pump = thread { while (pumping) { computer.answer(picture); Thread.sleep(100) } }
            try {
                val metrics = instrumentation.targetContext.resources.displayMetrics
                label("Blue harbour survey")
                SystemClock.sleep(1500)
                steps(metrics.widthPixels.toFloat(), metrics.heightPixels.toFloat())
            } finally {
                pumping = false
                pump.join()
                scope.cancel()
            }
        }
    }

    private fun openCanvas() {
        tap("Blue harbour survey")
        label("Done")
        label("Blue harbour survey")
        SystemClock.sleep(1500)
    }

    @Test fun theCanvasShowsThePickLockedAndPinches() = run { width, height ->
        tap("North Basin")
        shot("android-locked-card")
        openCanvas()
        shot("android-canvas-opened")
        assertEquals("Four options in the canvas\n${dump()}", 4, checks().size)
        assertEquals("Only the pick is checked, not the skipped question's default\n${dump()}", listOf(true, false, false, false), checks())
        tap("South Basin")
        tap("Red light")
        shot("android-canvas-after-taps")
        assertEquals("A tap in the canvas changes nothing\n${dump()}", listOf(true, false, false, false), checks())
        val opened = bounds(label("Blue harbour survey")).width()
        pinch(width * 0.25f, width * 0.75f)
        shot("android-canvas-zoomed")
        swipe(width * 0.8f, height * 0.6f, width * 0.2f, height * 0.6f)
        shot("android-canvas-panned")
        swipe(width * 0.2f, height * 0.6f, width * 0.8f, height * 0.6f)
        pinch(width * 0.8f, width * 0.15f)
        pinch(width * 0.8f, width * 0.15f)
        shot("android-canvas-pinched-out")
        val end = SystemClock.uptimeMillis() + 1500
        while (SystemClock.uptimeMillis() < end) {
            val now = find("Blue harbour survey")
            assertTrue("A pinch out snapped back to reading size\n${dump()}", now != null && bounds(now).width() < opened * 0.85)
            SystemClock.sleep(100)
        }
        tap("Done")
        await("Done did not close the canvas") { find("Done") == null }
        SystemClock.sleep(1500)
        // Done leaves the card where the canvas rested: drag it back until all four options show.
        for (turn in 1..12) {
            if (radios().size == 4) break
            swipe(width * 0.5f, height * 0.4f, width * 0.5f, height * 0.7f)
        }
        shot("android-locked-card-after")
        assertEquals("The card keeps the pick and leaves the skipped question unpicked\n${dump()}", listOf(true, false, false, false), checks())
    }

    private fun handsBack(name: String, close: () -> Unit) = run { width, height ->
        val before = bounds(label("Blue harbour survey")).top
        openCanvas()
        repeat(3) { swipe(width * 0.5f, height * 0.75f, width * 0.5f, height * 0.3f) }
        SystemClock.sleep(1000)
        shot("android-$name-canvas")
        close()
        await("$name did not close the canvas") { find("Done") == null }
        SystemClock.sleep(2000)
        shot("android-$name-card")
        val after = find("Blue harbour survey")
        assertTrue("$name left the card where it was\n${dump()}", after == null || bounds(after).top < before - 1)
    }

    @Test fun doneHandsTheCardBack() = handsBack("done") { tap("Done") }

    @Test fun backHandsTheCardBack() = handsBack("back") { automation.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK) }

    @Test fun escapeHandsTheCardBack() = handsBack("escape") { instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_ESCAPE) }
}
