package com.getinfinitary.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.view.textclassifier.TextClassificationManager
import android.view.textclassifier.TextLanguage
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.getinfinitary.kit.CardReadAsk
import com.getinfinitary.kit.CardReadSetting
import com.getinfinitary.kit.CardReading
import com.getinfinitary.kit.CardReadingPlan
import com.getinfinitary.kit.CardVoice
import com.getinfinitary.kit.PhoneCard
import com.getinfinitary.kit.PhoneFormats
import com.getinfinitary.kit.PhoneMessages
import com.getinfinitary.kit.PhoneSaved
import com.getinfinitary.kit.PhoneSentLine
import com.getinfinitary.kit.flag
import com.getinfinitary.kit.get
import com.getinfinitary.kit.text
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement

/**
 * Reading a card aloud (docs/android.md, "Reading a card aloud"), the iPhone's `CardReader`: the one reading in the app,
 * started only by a speaker button, Ctrl+Alt+S or the Read my card shortcut, and only while Read cards aloud is on in
 * Settings. What is read and when it stops are `CardReading`'s; this carries them to the speech engine and the screen.
 * It is the app's one sound with `CardSound`: a clip or a demo recording stops it, and it stops a clip. Everything here
 * runs on the main thread; the speech engine answers from its own threads through [main].
 */
object CardReader {
    /** The reading's own id for words that belong to no card, such as a first mate reply. */
    const val MESSAGE_ID = "message"

    private val reading = CardReading()
    private val main = Handler(Looper.getMainLooper())

    // What the screen draws of `reading`, copied after each change, since Compose observes only its own state.
    var phase by mutableStateOf(CardReading.Phase.Idle); private set
    var card by mutableStateOf<String?>(null); private set
    var index by mutableIntStateOf(0); private set
    var count by mutableIntStateOf(0); private set
    var speed by mutableDoubleStateOf(1.0); private set

    /** Whether the reading is of a card's body, whose lines a tap on the body can name. */
    var readsBody by mutableStateOf(false); private set

    /** The card in front, so a message read from its thread stops with it. */
    var front by mutableStateOf<String?>(null); private set

    /** The card the Read my card shortcut asked to read, until its body has drawn and it starts, and when it asked. */
    var waiting by mutableStateOf<Pair<String, Long>?>(null); private set

    /**
     * Settings' Read cards aloud switch, this phone's own (`CardReadSetting`); this is its one writer. It reads on where
     * nothing keeps it, as in a picture test, since it starts on.
     */
    var enabled by mutableStateOf(true); private set

    /** What speaks: the phone's own voices, or the journeys' clock (`ClockSpeech`), set before a reading starts. */
    var speech: CardSpeech? = null

    private var context: Context? = null
    private var saved: PhoneSaved? = null
    private var language: Lazy<String?> = lazyOf(null)

    /** A new one for each line spoken or stop, so a line that ends late after a stop, pause or jump is let go. */
    private var turn = 0

    /** The app's start: the kept switch, and unplugged headphones pausing a reading. */
    fun use(context: Context, saved: PhoneSaved) {
        this.context = context.applicationContext
        this.saved = saved
        enabled = CardReadSetting.saved(saved)
        ContextCompat.registerReceiver(
            context.applicationContext,
            object : BroadcastReceiver() {
                override fun onReceive(context: Context, intent: Intent) { handle(CardReading.Event.HeadphonesUnplugged) }
            },
            IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
    }

    /** Settings' switch; turning it off while reading stops the reading and drops a shortcut's waiting ask. */
    fun enable(on: Boolean) {
        enabled = on
        saved?.let { CardReadSetting.save(on, it) }
        if (!on) handle(CardReading.Event.SwitchedOff)
    }

    val isReading: Boolean get() = phase != CardReading.Phase.Idle

    fun isReading(card: String): Boolean = isReading && this.card == card

    /** Reads `lines` as the card's, from the first, in place of any reading and any clip. */
    fun start(card: String, lines: List<String>, body: Boolean = false) {
        waiting = null
        readsBody = body
        CardSound.stop()
        val context = context
        val words = lines.joinToString(" ")
        // Recognized on the speech engine's own thread, which the language recognizer asks for.
        language = lazy { context?.let { CardLanguage.of(it, words) } }
        perform(reading.start(card, lines, enabled))
    }

    /**
     * Words that are one message's: a thread message of `card`, which the card's own reading stops follow, or, with no
     * card, a first mate reply.
     */
    fun read(lines: List<String>, card: String = MESSAGE_ID) = start(card, lines)

    /** The Read my card shortcut's ask: the card starts reading once its body has drawn. */
    fun readOnceDrawn(card: String) { waiting = card to SystemClock.elapsedRealtime() }

    /** A card whose body drew tells the reader; the one the shortcut asked for, if the ask still holds, is read. */
    fun drew(card: String): Boolean {
        val (asked, at) = waiting ?: return false
        val now = SystemClock.elapsedRealtime()
        if (CardReadAsk.expired(at, now)) { waiting = null; return false }
        if (!CardReadAsk.starts(card, asked, at, now)) return false
        waiting = null
        return true
    }

    fun handle(event: CardReading.Event) {
        if (event == CardReading.Event.SwitchedOff) waiting = null
        if (!isReading) return
        perform(reading.apply(event))
    }

    /** The shown card changes: a reading of any other card or message stops. */
    fun inFront(card: String?) {
        front = card
        handle(CardReading.Event.Front(card))
    }

    fun stop() = handle(CardReading.Event.Stop)
    fun toggle() = perform(if (reading.phase == CardReading.Phase.Paused) reading.play() else reading.pause())
    fun back() = perform(reading.back())
    fun forward() = perform(reading.forward())
    fun jump(line: Int) = perform(reading.jump(line))
    fun cycleSpeed() = perform(reading.cycleSpeed())

    private fun perform(effect: CardReading.Effect) {
        when (effect) {
            CardReading.Effect.None -> {}
            CardReading.Effect.Halt -> { turn += 1; speaker()?.halt() }
            is CardReading.Effect.Speak -> {
                turn += 1
                val mine = turn
                val line = effect.line
                speaker()?.speak(reading.lines[line], language, reading.speed) {
                    main.post { if (mine == turn) perform(reading.finished(line)) }
                }
            }
        }
        phase = reading.phase
        card = reading.card
        index = reading.index
        count = reading.lines.size
        speed = reading.speed
    }

    private fun speaker(): CardSpeech? = speech ?: context?.let { PhoneSpeech(it) }?.also { speech = it }
}

/**
 * What speaks one line at a time: the phone's own voices, or, in the journeys, a clock. Another voice goes behind this,
 * as another implementation; the reading rules never change for it.
 */
interface CardSpeech {
    /**
     * Speaks `line` in the card's `language`, replacing anything now speaking, and calls `done` once, on any thread, when
     * it has been spoken whole. A line stopped or replaced never calls it.
     */
    fun speak(line: String, language: Lazy<String?>, speed: Double, done: () -> Unit)

    /** Stops what speaks and gives the sound back. */
    fun halt()
}

/**
 * Android's `TextToSpeech` in the best installed voice for the card's language (`CardVoice.best`), on a thread of its own,
 * holding the sound while it speaks: a call or another app taking it pauses the reading. Only voices that speak on the
 * phone are picked, so a card's words never leave it for a network voice.
 */
class PhoneSpeech(context: Context) : CardSpeech {
    private val app = context.applicationContext
    private val worker = Executors.newSingleThreadExecutor { Thread(it, "card-speech").apply { isDaemon = true } }
    private val main = Handler(Looper.getMainLooper())
    private val audio = app.getSystemService(AudioManager::class.java)
    private val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(attributes)
        .setOnAudioFocusChangeListener({ change ->
            if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                CardReader.handle(CardReading.Event.Interrupted)
            }
        }, main).build()

    // The worker's alone: the engine, whether it started, the line waiting for its start, and the voices picked.
    private var engine: TextToSpeech? = null
    private var ready: Boolean? = null
    private var queued: (() -> Unit)? = null
    private val picked = mutableMapOf<String, Voice?>()
    private var next = 0

    /** The utterance that ends each line now being said, with its `done`; the engine's threads read it. */
    private val pending = ConcurrentHashMap<String, () -> Unit>()
    @Volatile private var current = ""

    override fun speak(line: String, language: Lazy<String?>, speed: Double, done: () -> Unit) {
        worker.execute {
            pending.clear()
            queued = null
            val engine = engine ?: start()
            when (ready) {
                null -> queued = { say(engine, line, language, speed, done) }
                true -> say(engine, line, language, speed, done)
                // No speech engine is installed or it would not start: the reading ends, as a clip that cannot play does.
                false -> main.post { CardReader.stop() }
            }
        }
    }

    override fun halt() {
        worker.execute {
            pending.clear()
            queued = null
            engine?.stop()
            audio?.abandonAudioFocusRequest(focus)
        }
    }

    private fun start(): TextToSpeech {
        val made = TextToSpeech(app) { status ->
            worker.execute {
                ready = status == TextToSpeech.SUCCESS
                val waiting = queued
                queued = null
                if (ready == true) waiting?.invoke() else if (waiting != null) main.post { CardReader.stop() }
            }
        }
        made.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) { utteranceId?.let(pending::remove)?.invoke() }
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) { failed(utteranceId) }
            override fun onError(utteranceId: String?, errorCode: Int) { failed(utteranceId) }
        })
        engine = made
        return made
    }

    /** A line the engine could not say ends the reading, which would otherwise wait on it for good. */
    private fun failed(utterance: String?) {
        if (utterance == null || !utterance.startsWith(current)) return
        pending.clear()
        main.post { CardReader.stop() }
    }

    private fun say(engine: TextToSpeech, line: String, language: Lazy<String?>, speed: Double, done: () -> Unit) {
        if (!voice(engine, language.value)) {
            main.post { CardReader.stop() }
            return
        }
        if (audio?.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_FAILED) {
            main.post { CardReader.handle(CardReading.Event.Interrupted) }
            return
        }
        engine.setAudioAttributes(attributes)
        engine.setSpeechRate(speed.toFloat())
        val id = "line-${++next}"
        current = id
        val pieces = pieces(line, TextToSpeech.getMaxSpeechInputLength())
        pending[id] = done
        pieces.forEachIndexed { at, piece ->
            engine.speak(piece, if (at == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, if (at == pieces.lastIndex) id else "$id-$at")
        }
    }

    /**
     * The best installed voice on the phone for the card's language, then the phone's; the engine's own pick with none.
     * False when the voice it ends on needs the network, which would send the card's words off the phone, or when the
     * engine names no voice, whose network use it cannot tell.
     */
    private fun voice(engine: TextToSpeech, language: String?): Boolean {
        val key = language.orEmpty()
        val voice = if (picked.containsKey(key)) picked[key] else {
            val local = runCatching { engine.voices }.getOrNull().orEmpty()
                .filter { !it.isNetworkConnectionRequired && TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features }
            val id = CardVoice.best(local.map { CardVoice.Candidate(it.name, it.locale.toLanguageTag(), it.quality) }, language, Locale.getDefault().toLanguageTag())
            local.firstOrNull { it.name == id }.also { picked[key] = it }
        }
        if (voice != null) engine.voice = voice else engine.language = Locale.getDefault()
        return runCatching { engine.voice?.isNetworkConnectionRequired == false }.getOrDefault(false)
    }

    /** A line longer than the engine takes at once, cut at spaces into pieces it takes, said one after another. */
    private fun pieces(line: String, most: Int): List<String> {
        if (line.length <= most) return listOf(line)
        val pieces = mutableListOf<String>()
        var rest = line
        while (rest.length > most) {
            val cut = rest.lastIndexOf(' ', most).takeIf { it > 0 } ?: most
            pieces += rest.substring(0, cut)
            rest = rest.substring(cut).trimStart()
        }
        if (rest.isNotEmpty()) pieces += rest
        return pieces
    }
}

/** The language of a card's words, as the iPhone's `CardVoice.language(of:)`: the system's recognizer, off the main thread. */
internal object CardLanguage {
    fun of(context: Context, words: String): String? = runCatching {
        val classifier = context.getSystemService(TextClassificationManager::class.java)?.textClassifier ?: return null
        val found = classifier.detectLanguage(TextLanguage.Request.Builder(words.take(MAX_CHARS)).build())
        if (found.localeHypothesisCount == 0) return null
        val locale = found.getLocale(0)
        locale.toLanguageTag().takeIf { found.getConfidenceScore(locale) >= SURE && it != "und" }
    }.getOrNull()

    /** The recognizer reads a card's start; its language rarely changes after it. */
    private const val MAX_CHARS = 2_000

    /** Below this the words are read in the phone's own language. */
    private const val SURE = 0.5f
}

/**
 * The journeys' stand-in: each line takes `lineMs` at speed 1, shorter at a higher speed, with no sound. An emulator in
 * CI has no speech engine voice installed and no sound device, so the journeys put it in `CardReader.speech`.
 */
class ClockSpeech(private val lineMs: Long) : CardSpeech {
    private val main = Handler(Looper.getMainLooper())
    private var current = 0

    /** Every line asked for, in order, so a journey reads what would have been said. */
    val said = mutableListOf<String>()

    override fun speak(line: String, language: Lazy<String?>, speed: Double, done: () -> Unit) {
        main.post {
            current += 1
            val mine = current
            said += line
            main.postDelayed({ if (mine == current) done() }, (lineMs / speed).toLong())
        }
    }

    override fun halt() { main.post { current += 1 } }
}

/** The reading strip under the card's body, read from [CardReader], while it reads. */
@Composable
fun CardReadingStrip() {
    if (!CardReader.isReading) return
    CardReadingStrip(
        CardReader.phase, CardReader.index, CardReader.count, CardReader.speed,
        CardReader::toggle, CardReader::stop, CardReader::back, CardReader::forward, CardReader::cycleSpeed,
    )
}

/**
 * The reading strip, in the sound strip's place and look: the micro label with the line count, then Pause or Play, Stop,
 * the previous and next line, and the speed, as the iPhone's `CardReadingStrip` draws it.
 */
@Composable
fun CardReadingStrip(
    phase: CardReading.Phase, index: Int, count: Int, speed: Double,
    onToggle: () -> Unit, onStop: () -> Unit, onBack: () -> Unit, onForward: () -> Unit, onSpeed: () -> Unit,
) {
    val palette = LocalPalette.current
    Column(
        Modifier.fillMaxWidth().padding(horizontal = PhoneTheme.space4, vertical = PhoneTheme.space2).testTag("card-reading"),
        verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(PhoneTheme.space3), verticalAlignment = Alignment.CenterVertically) {
            Text(PhoneMessages.`phoneReadWord`().uppercase(), style = PhoneFonts.micro, color = palette.secondary, maxLines = 1)
            Text(
                PhoneMessages.`phoneReadLines`(`count` = PhoneFormats.decimal(count.toDouble()), `current` = PhoneFormats.decimal(index + 1.0)),
                style = PhoneFonts.caption, color = palette.secondary, maxLines = 1, modifier = Modifier.testTag("card-reading-count"),
            )
        }
        // The speed is measured before the weighted controls, so a narrow card (a 320dp phone, or large text) narrows the
        // gap before it rather than cutting its rate to "1.25". The 48dp targets touch, 48dp apart, as the iPhone's 36pt
        // buttons with their 12pt gap are.
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f, fill = false), verticalAlignment = Alignment.CenterVertically) {
                val paused = phase == CardReading.Phase.Paused
                ReadingControl(if (paused) PhoneIcons.play else PhoneIcons.pause,
                    if (paused) PhoneMessages.`uiPictureViewerPlay`() else PhoneMessages.`uiPictureViewerPause`(), "card-reading-toggle", true, onToggle)
                ReadingControl(PhoneIcons.square, PhoneMessages.`phoneReadStop`(), "card-reading-stop", true, onStop)
                ReadingControl(PhoneIcons.skipBack, PhoneMessages.`phoneReadPrevious`(), "card-reading-back", index > 0, onBack)
                ReadingControl(PhoneIcons.skipForward, PhoneMessages.`phoneReadNext`(), "card-reading-forward", index + 1 < count, onForward)
            }
            val rate = rate(speed)
            val label = PhoneMessages.`phoneReadSpeed`(`rate` = rate)
            Box(
                Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp).testTag("card-reading-speed").clickable(role = Role.Button, onClick = onSpeed)
                    // A pressable node with a description and a child of its own hands the description to a stand-in child,
                    // away from its tag, as the stack's new-cards button found: cleared here, inside the press, the tag, the
                    // press and the words stay on one node, which a test finds and a screen reader reads once.
                    .clearAndSetSemantics { contentDescription = label },
                contentAlignment = Alignment.Center,
            ) { Text(rate, style = PhoneFonts.mono, color = palette.text, maxLines = 1) }
        }
    }
}

/** The speed as the strip writes it: 1, 1.25, 1.5 or 2 in the phone's own decimal mark, with the multiplication sign. */
fun rate(speed: Double): String = PhoneFormats.decimal(speed) + "\u00D7"

@Composable
private fun ReadingControl(icon: ImageVector, label: String, tag: String, enabled: Boolean, onClick: () -> Unit) {
    val palette = LocalPalette.current
    IconButton(onClick = onClick, enabled = enabled, modifier = Modifier.size(48.dp).testTag(tag).semantics { contentDescription = label }) {
        Icon(icon, contentDescription = null, tint = if (enabled) palette.text else palette.muted, modifier = Modifier.size(18.dp))
    }
}

/**
 * A card head's speaker: Read aloud, then Stop reading while this card reads, as the iPhone's head button. `tag` names
 * the side it stands on, `read-aloud-card` on the face and `read-aloud-thread` on the back.
 */
@Composable
fun CardReadButton(card: String, tag: String, onPress: () -> Unit) {
    val palette = LocalPalette.current
    val reading = CardReader.isReading(card)
    val label = if (reading) PhoneMessages.`phoneReadStop`() else PhoneMessages.`phoneReadAloud`()
    IconButton(onClick = onPress, modifier = Modifier.size(48.dp).testTag(tag).semantics { contentDescription = label }) {
        Icon(if (reading) PhoneIcons.speakerOff else PhoneIcons.speaker, contentDescription = null, tint = palette.secondary,
            modifier = Modifier.size(18.dp))
    }
}

/** The card whose thread the lines under it belong to, so a thread message's speaker reads it as that card's. */
val LocalReadingCard = compositionLocalOf<String?> { null }

/**
 * A message's Read aloud, only while Read cards aloud is on: a button beside the words, which keep their own long press
 * for selecting text. `card` is the card whose thread the message is from, so its reading stops and shows its strip with
 * that card; a first mate reply belongs to none. It keeps the line's own height; Compose widens its touch to 48dp.
 */
@Composable
fun MessageReadButton(lines: List<String>, card: String = CardReader.MESSAGE_ID, tag: String = "read-aloud-message") {
    if (!CardReader.enabled || lines.isEmpty()) return
    val palette = LocalPalette.current
    val label = PhoneMessages.`phoneReadAloud`()
    Box(
        Modifier.size(32.dp, 24.dp).clickable(role = Role.Button) { CardReader.read(lines, card) }
            .semantics { contentDescription = label }.testTag(tag),
        contentAlignment = Alignment.Center,
    ) { Icon(PhoneIcons.speaker, contentDescription = null, tint = palette.secondary, modifier = Modifier.size(16.dp)) }
}

/** The reading strip for words that belong to no card (a first mate reply), drawn where the reply is. */
@Composable
fun MessageReadingStrip() {
    if (CardReader.isReading(CardReader.MESSAGE_ID)) CardReadingStrip()
}

/** A thread message's lines: who wrote it, then its words. */
fun threadReadLines(message: JsonElement): List<String> {
    val who = message["who"].text ?: "host"
    return CardReadingPlan.lines(listOf(CardReadingPlan.Message(PhoneCardWords.threadWho[who] ?: who, PhoneSentLine.words(message))))
}

/**
 * Reading the shown card aloud, the iPhone's `PhoneCardRead` and `PhoneCardReadingFollows`: what its speaker buttons and
 * Ctrl+Alt+S do, and what stops a reading of it. The face reads the title, the body's lines in drawn order from `body`,
 * then the choices in the footer's order naming the default; with the thread showing, the title and each message with who
 * wrote it.
 */
@Composable
internal fun cardReadAloud(
    card: PhoneCard, shown: Boolean, showsBack: Boolean, messages: List<JsonElement>, drawn: Boolean, body: () -> CardBody?,
): CardReadAloud {
    val scope = rememberCoroutineScope()
    val now by rememberUpdatedState(card)
    val back by rememberUpdatedState(showsBack)
    val thread by rememberUpdatedState(messages)
    val begin: () -> Unit = remember(card.id) {
        {
            val asked = now
            if (CardReader.enabled && !asked.isPast && CardReader.front == asked.id) scope.launch {
                val onBack = back
                val lines = if (onBack) {
                    listOf(asked.title) + thread.flatMap(::threadReadLines)
                } else {
                    val choices = asked.actions.sortedBy { if (it["variant"].text == "ghost") 0 else if (it["default"].flag) 2 else 1 }
                        .map { CardReadingPlan.Choice(asked.label(it).orEmpty(), it["default"].flag) }
                    CardReadingPlan.lines(asked.title, body()?.readLines().orEmpty(), choices)
                }
                // The card may have left the front while the body answered.
                if (CardReader.front != asked.id || !CardReader.enabled || now.isPast) return@launch
                CardReader.start(asked.id, lines, body = !onBack)
            }
        }
    }
    val toggle: () -> Unit = { if (CardReader.isReading(card.id)) CardReader.stop() else begin() }

    DisposableEffect(card.id) { onDispose { CardReader.handle(CardReading.Event.Closed(card.id)) } }
    // Reading stops as the sound does, and with the same reasons: another card in front, an answer, a revision, a clip.
    LaunchedEffect(shown) {
        if (shown) CardReader.inFront(card.id) else if (CardReader.front == card.id) CardReader.inFront(null)
    }
    LaunchedEffect(card.isPast) { if (card.isPast) CardReader.handle(CardReading.Event.Answered(card.id)) }
    var revision by remember(card.id) { mutableStateOf(card.currentUpdateId) }
    LaunchedEffect(card.currentUpdateId) {
        if (card.currentUpdateId != revision) { revision = card.currentUpdateId; CardReader.handle(CardReading.Event.Revised(card.id)) }
    }
    // A shortcut's ask made while this card already shows and has drawn starts here; one made earlier starts as it draws.
    LaunchedEffect(shown, drawn, CardReader.waiting) {
        if (shown && drawn && CardReader.front == card.id && CardReader.drew(card.id)) begin()
    }
    val reads = CardReader.isReading(card.id) && CardReader.readsBody
    LaunchedEffect(reads) { body()?.readingOn(reads) }
    val offered = CardReader.enabled && !card.isPast
    CardReadKeys.Register(shown && offered) { toggle() }
    // The body keeps the first page's events, so its taps read the side shown now through `back`.
    val jump: (Int) -> Unit = remember(card.id) {
        { line -> if (CardReader.isReading(now.id) && CardReader.readsBody && !back) CardReader.jump(1 + line) }
    }
    return CardReadAloud(toggle.takeIf { offered }, jump)
}

/**
 * The shown card's reading: `toggle`, its speakers' press, null while the card offers none (Read cards aloud is off, or
 * the card is a past one); `jump`, a tap on a line of the body while its body reads, which moves the reading there.
 */
internal class CardReadAloud(val toggle: (() -> Unit)?, val jump: (Int) -> Unit)

/**
 * The shown card's speaker, which Ctrl+Alt+S presses, as Option-Command-S does on the iPhone: the shown card on Home
 * registers its own while it offers reading, and the workspace's keys press it.
 */
internal object CardReadKeys {
    private var press: (() -> Unit)? = null

    fun press(): Boolean = press?.let { it(); true } ?: false

    @Composable
    fun Register(active: Boolean, onPress: () -> Unit) {
        val current by rememberUpdatedState(onPress)
        DisposableEffect(active) {
            if (!active) return@DisposableEffect onDispose {}
            val entry: () -> Unit = { current() }
            press = entry
            onDispose { if (press === entry) press = null }
        }
    }
}

/**
 * Settings' Read cards aloud row on the Appearance page, drawn as Swipe to decide's: the switch and its hint, this phone's
 * own and on from the start. The whole row turns it, so a tap or Enter on its words does as the switch.
 */
@Composable
fun ReadCardsAloudRow() {
    val palette = LocalPalette.current
    val on = CardReader.enabled
    Spacer(Modifier.height(PhoneTheme.space2))
    Column(verticalArrangement = Arrangement.spacedBy(PhoneTheme.space2)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .toggleable(value = on, role = Role.Switch, onValueChange = CardReader::enable)
                .testTag("phone-read-cards-aloud"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(PhoneMessages.`phoneReadSetting`(), style = PhoneFonts.headline, color = palette.text, modifier = Modifier.weight(1f))
            Switch(
                checked = on, onCheckedChange = null,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = palette.onAccent, checkedTrackColor = palette.accent,
                    uncheckedThumbColor = palette.secondary, uncheckedTrackColor = palette.panel, uncheckedBorderColor = palette.lineStrong,
                ),
            )
        }
        Text(PhoneMessages.`phoneReadSettingHint`(), style = PhoneFonts.callout, color = palette.secondary)
    }
}
