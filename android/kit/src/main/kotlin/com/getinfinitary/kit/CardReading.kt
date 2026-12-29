package com.getinfinitary.kit

import kotlinx.serialization.json.JsonElement

/**
 * Reading a card aloud (docs/android.md, "Reading a card aloud"), the iPhone's `CardReadingPlan`: what is read and in
 * what order. Apart from the speech engine and the screen, so the kit's tests reach it.
 */
object CardReadingPlan {
    /**
     * One line the card's body script returned: its words, and whether it is a recommended option. The script writes
     * no language of its own; the phone words "recommended" here.
     */
    data class BodyLine(val text: String, val recommended: Boolean = false) {
        companion object {
            /** From the script's answer: a list of `{text, recommended?}`. */
            fun read(value: JsonElement): BodyLine? = value["text"].text?.let { BodyLine(it, value["recommended"].flag) }
        }
    }

    data class Choice(val label: String, val isDefault: Boolean)

    data class Message(val who: String, val words: String)

    /** The title first, the body in drawn order, then the choices in their drawn order naming the default. */
    fun lines(title: String, body: List<BodyLine>, choices: List<Choice>): List<String> {
        val lines = mutableListOf(squash(title))
        for (line in body) {
            val words = squash(line.text)
            if (words.isEmpty()) continue
            lines += if (line.recommended) "$words, ${PhoneMessages.`phoneReadRecommended`()}" else words
        }
        val labels = choices.mapNotNull { choice ->
            val label = squash(choice.label)
            when {
                label.isEmpty() -> null
                choice.isDefault -> PhoneMessages.`phoneReadDefault`(`label` = label)
                else -> label
            }
        }
        if (labels.isNotEmpty()) { lines += PhoneMessages.`phoneReadChoices`(); lines += labels }
        return lines.filter { it.isNotEmpty() }
    }

    /** A card's thread: who wrote each message, then its words. */
    fun lines(thread: List<Message>): List<String> =
        thread.flatMap { listOf(PhoneMessages.`phoneReadSays`(`who` = squash(it.who)), squash(it.words)) }.filter { it.isNotEmpty() }

    // `Char.isWhitespace` counts the no-break spaces too, as Swift's `isWhitespace` does, which `\s` would not.
    private fun squash(text: String): String {
        val words = StringBuilder()
        var gap = false
        for (c in text) {
            if (c.isWhitespace()) { gap = words.isNotEmpty(); continue }
            if (gap) { words.append(' '); gap = false }
            words.append(c)
        }
        return words.toString()
    }
}

/** The voice a card's words are spoken in: the best installed one for the card's language, the iPhone's `CardVoice`. */
object CardVoice {
    /**
     * One installed voice: its name, its BCP 47 tag such as `en-GB`, and its quality, higher better, as Android's
     * `Voice.getQuality` rates it.
     */
    data class Candidate(val id: String, val language: String, val quality: Int)

    /**
     * Best quality first among the voices that speak the card's language (its region first when the phone's own
     * language names one), falling back to the phone's language, then to nothing: the speech engine's own pick.
     */
    fun best(voices: List<Candidate>, language: String?, phone: String): String? {
        val phoneTag = voiceTag(phone)
        val wanted = language?.let(::voiceTag)
        if (wanted != null) {
            val tag = if (wanted == primary(wanted)) regioned(wanted, phoneTag) else wanted
            pick(voices, tag)?.let { return it.id }
        }
        return pick(voices, phoneTag)?.id
    }

    /**
     * The language's tag as the phone's voices write it: the language recognizer and the phone's own language name
     * Chinese by script (`zh-Hans`, `zh-Hant`), where its voices name it by region (`zh-CN`, `zh-TW`, `zh-HK`).
     */
    fun voiceTag(tag: String): String {
        val parts = tag.split('-', '_')
        if (parts.firstOrNull()?.lowercase() != "zh") return tag
        // i18n-exempt: BCP 47 language tags the speech engine's voices are named by, never shown
        if ("Hans" in parts) return "zh-CN"
        // i18n-exempt: BCP 47 language tags the speech engine's voices are named by, never shown
        if ("Hant" in parts) return if ("HK" in parts || "MO" in parts) "zh-HK" else "zh-TW"
        return tag
    }

    private fun primary(tag: String): String = tag.split('-', '_').first().lowercase()

    private fun same(a: String, b: String): Boolean = a.replace('_', '-').equals(b.replace('_', '-'), ignoreCase = true)

    private fun pick(voices: List<Candidate>, tag: String): Candidate? {
        val matching = voices.filter { primary(it.language) == primary(tag) }
        val exact = matching.filter { same(it.language, tag) }
        // `maxBy` keeps the first of equals: the first voice the system lists, which is how it orders its own choice.
        return exact.ifEmpty { matching }.maxByOrNull { it.quality }
    }

    /** A bare language takes the phone's region when the phone speaks it too, so English words read in the phone's own English. */
    private fun regioned(language: String, phone: String): String =
        if (primary(phone) == language.lowercase()) phone else language
}

/** When reading starts, pauses and stops, the iPhone's `CardReading`. One reading at a time: a card's lines, where it stands and how fast. */
class CardReading {
    enum class Phase { Idle, Reading, Paused }

    /** What happens to the card or the phone that the reading follows. */
    sealed interface Event {
        data object Stop : Event
        data class Answered(val card: String) : Event
        data class Closed(val card: String) : Event
        /** The card in front is now this one, or none. */
        data class Front(val card: String?) : Event
        data object ClipStarted : Event
        data class Revised(val card: String) : Event
        data object SwitchedOff : Event
        /** A call, the assistant or another app took the sound. */
        data object Interrupted : Event
        data object HeadphonesUnplugged : Event
        /** The phone locked or the app left the front. */
        data object LeftFront : Event
    }

    /** What the speech engine does next. */
    sealed interface Effect {
        data class Speak(val line: Int) : Effect
        data object Halt : Effect
        data object None : Effect
    }

    var phase: Phase = Phase.Idle; private set
    var card: String? = null; private set
    var lines: List<String> = emptyList(); private set
    var index: Int = 0; private set
    var speed: Double = 1.0; private set

    /** Starts a card's lines from the first, replacing any reading. Off in Settings, nothing starts. */
    fun start(card: String, lines: List<String>, enabled: Boolean): Effect {
        if (!enabled || lines.isEmpty()) return Effect.None
        this.card = card; this.lines = lines; index = 0; phase = Phase.Reading
        return Effect.Speak(0)
    }

    fun pause(): Effect {
        if (phase != Phase.Reading) return Effect.None
        phase = Phase.Paused
        return Effect.Halt
    }

    fun play(): Effect {
        if (phase != Phase.Paused) return Effect.None
        phase = Phase.Reading
        return Effect.Speak(index)
    }

    /** A line's utterance ended. One for a line already left (after Stop, a jump or a pause) is let go. */
    fun finished(line: Int): Effect {
        if (phase != Phase.Reading || line != index) return Effect.None
        if (index + 1 < lines.size) { index += 1; return Effect.Speak(index) }
        return end()
    }

    fun back(): Effect = move(index - 1)

    fun forward(): Effect = move(index + 1)

    fun jump(line: Int): Effect = move(line)

    private fun move(line: Int): Effect {
        if (phase == Phase.Idle || line !in lines.indices) return Effect.None
        index = line
        // A line moved to while paused waits for Play, and plays from there.
        return if (phase == Phase.Reading) Effect.Speak(line) else Effect.None
    }

    /** The next speed in the strip's cycle. */
    fun cycleSpeed(): Effect {
        val at = SPEEDS.indexOf(speed).coerceAtLeast(0)
        speed = SPEEDS[(at + 1) % SPEEDS.size]
        // A new speed is heard from the line now being said.
        return if (phase == Phase.Reading) Effect.Speak(index) else Effect.None
    }

    fun apply(event: Event): Effect {
        if (phase == Phase.Idle) return Effect.None
        return when (event) {
            Event.Stop, Event.ClipStarted, Event.SwitchedOff -> end()
            is Event.Answered -> if (event.card == card) end() else Effect.None
            is Event.Closed -> if (event.card == card) end() else Effect.None
            is Event.Revised -> if (event.card == card) end() else Effect.None
            is Event.Front -> if (event.card == card) Effect.None else end()
            Event.Interrupted, Event.HeadphonesUnplugged, Event.LeftFront -> pause()
        }
    }

    private fun end(): Effect {
        phase = Phase.Idle; card = null; lines = emptyList(); index = 0
        return Effect.Halt
    }

    companion object {
        val SPEEDS: List<Double> = listOf(1.0, 1.25, 1.5, 2.0)
    }
}

/**
 * What the Read my card app shortcut does, the iPhone's `CardReadAsk` for its Siri phrase, and how long its ask holds
 * for the card's body to draw.
 */
object CardReadAsk {
    sealed interface Outcome {
        data object Off : Outcome
        data object NotJoined : Outcome
        data object None : Outcome
        data class Read(val card: String) : Outcome
    }

    /**
     * How long an ask holds, in milliseconds: the app opens the card and draws its body within seconds, and an ask the
     * card never answered must not start a reading when the card is opened much later.
     */
    const val WAIT_LIMIT_MS: Long = 15_000

    /** The shortcut's outcome: the switch off says so before anything else, then no computer joined, then no card waiting. */
    fun outcome(enabled: Boolean, joined: Boolean, firstCard: String?): Outcome = when {
        !enabled -> Outcome.Off
        !joined -> Outcome.NotJoined
        firstCard == null -> Outcome.None
        else -> Outcome.Read(firstCard)
    }

    /** Whether a card whose body drew starts the reading asked for `askedCard` at `askedAt`: only that card, within the limit. */
    fun starts(card: String, askedCard: String, askedAt: Long, now: Long): Boolean =
        now - askedAt <= WAIT_LIMIT_MS && askedCard == card

    /** Whether an ask made at `at` is past its limit and is dropped. */
    fun expired(at: Long, now: Long): Boolean = now - at > WAIT_LIMIT_MS
}

/**
 * Settings' Read cards aloud switch, this phone's own and never sent to the computer, as the iPhone keeps
 * `phone.readCardsAloud`: on until a person turns it off, so a key never written reads as on.
 */
object CardReadSetting {
    const val KEY = "phone.readCardsAloud"

    fun saved(saved: PhoneSaved): Boolean = saved.read(KEY) != "false"

    fun save(on: Boolean, saved: PhoneSaved) = saved.write(KEY, if (on) null else "false")
}
