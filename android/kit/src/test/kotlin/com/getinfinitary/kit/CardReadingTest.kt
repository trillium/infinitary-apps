package com.getinfinitary.kit

import kotlinx.serialization.json.JsonArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.Locale

/**
 * Reading a card aloud on Android, the iPhone's feature (INA-167's approved plan) built on the Android kit: what is read
 * and in what order, the voice picked for the card's language, when reading starts, pauses and stops, and what the Read
 * my card shortcut answers. The iPhone's `CardReadingTests` checks the same rules; the speech engine and the screen are
 * the journey's.
 */
class CardReadingTest {
    @Before fun words() = EnglishWords.use()

    // What is read

    /** The strip's speed is written in the phone's own decimal mark (docs/i18n.md). */
    @Test fun theReadingSpeedUsesThePhonesDecimalMark() {
        assertEquals("1,25", PhoneFormats.decimal(1.25, Locale.GERMANY))
        assertEquals("1.25", PhoneFormats.decimal(1.25, Locale.US))
        assertEquals("2", PhoneFormats.decimal(2.0, Locale.FRANCE))
    }

    @Test fun theTitleComesFirstAndTheChoicesLastNamingTheDefault() {
        val lines = CardReadingPlan.lines(
            "Merge the footer fix",
            listOf(CardReadingPlan.BodyLine("It moves the footer.")),
            listOf(CardReadingPlan.Choice("Merge", isDefault = true), CardReadingPlan.Choice("Not yet", isDefault = false)),
        )
        assertEquals(listOf("Merge the footer fix", "It moves the footer.", "Choices", "Merge, the default", "Not yet"), lines)
    }

    @Test fun aRecommendedOptionSaysSo() {
        val lines = CardReadingPlan.lines(
            "Plan",
            listOf(
                CardReadingPlan.BodyLine("Where should it ship?"), CardReadingPlan.BodyLine("iPhone only", recommended = true),
                CardReadingPlan.BodyLine("Both"),
            ),
            emptyList(),
        )
        assertEquals(listOf("Plan", "Where should it ship?", "iPhone only, recommended", "Both"), lines)
    }

    @Test fun emptyAndWhitespaceLinesAreDroppedAndRunsOfSpaceFold() {
        val lines = CardReadingPlan.lines(
            "  A \n title ", listOf(CardReadingPlan.BodyLine("   "), CardReadingPlan.BodyLine("One \u00A0 two\nthree")), emptyList(),
        )
        assertEquals(listOf("A title", "One two three"), lines)
    }

    @Test fun theBodyScriptsLinesAreReadWithTheirRecommendedMark() {
        val lines = json(listOf(mapOf("text" to "Both"), mapOf("text" to "Android only", "recommended" to true), mapOf("other" to 1)))
            .let { it as JsonArray }.mapNotNull(CardReadingPlan.BodyLine::read)
        assertEquals(listOf(CardReadingPlan.BodyLine("Both"), CardReadingPlan.BodyLine("Android only", recommended = true)), lines)
    }

    @Test fun aThreadReadsWhoWroteEachMessageThenItsWords() {
        assertEquals(
            listOf("First mate:", "Done.", "You:", "Thanks"),
            CardReadingPlan.lines(listOf(CardReadingPlan.Message("First mate", "Done."), CardReadingPlan.Message("You", "Thanks"))),
        )
    }

    // The voice: Android rates a voice's quality from 100 (very low) to 500 (very high).

    private val voices = listOf(
        CardVoice.Candidate("alex", "en-US", 300), CardVoice.Candidate("samantha-high", "en-US", 400),
        CardVoice.Candidate("daniel-very-high", "en-GB", 500), CardVoice.Candidate("thomas", "fr-FR", 300),
        CardVoice.Candidate("kyoko", "ja-JP", 400),
    )

    @Test fun theBestInstalledVoiceForTheCardsLanguageWins() {
        assertEquals("thomas", CardVoice.best(voices, "fr", "en-US"))
        assertEquals("kyoko", CardVoice.best(voices, "ja", "en-US"))
        // English words read in the phone's own English first.
        assertEquals("samantha-high", CardVoice.best(voices, "en", "en-US"))
        assertEquals("daniel-very-high", CardVoice.best(voices, "en", "en-GB"))
    }

    @Test fun chineseByScriptFindsTheVoiceNamedByRegion() {
        val chinese = listOf(
            CardVoice.Candidate("tingting", "zh-CN", 300), CardVoice.Candidate("meijia", "zh-TW", 300),
            CardVoice.Candidate("sinji", "zh-HK", 300),
        )
        assertEquals("tingting", CardVoice.best(chinese, "zh-Hans", "en-US"))
        assertEquals("meijia", CardVoice.best(chinese, "zh-Hant", "en-US"))
        assertEquals("sinji", CardVoice.best(chinese, null, "zh-Hant-HK"))
        assertEquals("tingting", CardVoice.best(chinese, null, "zh-Hans-US"))
    }

    @Test fun aLanguageWithNoVoiceFallsBackToThePhonesLanguage() {
        assertEquals("kyoko", CardVoice.best(voices, "de", "ja-JP"))
        assertEquals("thomas", CardVoice.best(voices, null, "fr-FR"))
        assertNull(CardVoice.best(voices, "de", "ar-SA"))
    }

    // Starting, pausing and stopping

    private fun started(card: String = "c1"): CardReading = CardReading().also {
        assertEquals(CardReading.Effect.Speak(0), it.start(card, listOf("Title", "One", "Two"), enabled = true))
    }

    @Test fun nothingStartsWhileReadCardsAloudIsOffOrThereIsNothingToRead() {
        val reading = CardReading()
        assertEquals(CardReading.Effect.None, reading.start("c1", listOf("Title"), enabled = false))
        assertEquals(CardReading.Effect.None, reading.start("c1", emptyList(), enabled = true))
        assertEquals(CardReading.Phase.Idle, reading.phase)
    }

    @Test fun eachLineEndingSpeaksTheNextAndTheLastEndsTheReading() {
        val reading = started()
        assertEquals(CardReading.Effect.Speak(1), reading.finished(0))
        assertEquals(CardReading.Effect.Speak(2), reading.finished(1))
        assertEquals(CardReading.Effect.Halt, reading.finished(2))
        assertEquals(CardReading.Phase.Idle, reading.phase)
        assertNull(reading.card)
        assertTrue(reading.lines.isEmpty())
    }

    @Test fun eachStopRuleEndsTheReading() {
        for (event in listOf(
            CardReading.Event.Stop, CardReading.Event.Answered("c1"), CardReading.Event.Closed("c1"), CardReading.Event.Front("c2"),
            CardReading.Event.Front(null), CardReading.Event.ClipStarted, CardReading.Event.Revised("c1"), CardReading.Event.SwitchedOff,
        )) {
            val reading = started()
            assertEquals("$event", CardReading.Effect.Halt, reading.apply(event))
            assertEquals("$event", CardReading.Phase.Idle, reading.phase)
            assertNull("$event", reading.card)
        }
    }

    @Test fun whatHappensToAnotherCardLeavesTheReadingAlone() {
        for (event in listOf(
            CardReading.Event.Answered("c2"), CardReading.Event.Closed("c2"), CardReading.Event.Revised("c2"), CardReading.Event.Front("c1"),
        )) {
            val reading = started()
            assertEquals("$event", CardReading.Effect.None, reading.apply(event))
            assertEquals("$event", CardReading.Phase.Reading, reading.phase)
        }
    }

    @Test fun aCallUnpluggedHeadphonesOrLeavingTheFrontPausesAndPlayGoesOnFromTheSameLine() {
        for (event in listOf(CardReading.Event.Interrupted, CardReading.Event.HeadphonesUnplugged, CardReading.Event.LeftFront)) {
            val reading = started()
            reading.finished(0)
            assertEquals("$event", CardReading.Effect.Halt, reading.apply(event))
            assertEquals("$event", CardReading.Phase.Paused, reading.phase)
            assertEquals("$event", 1, reading.index)
            assertEquals("$event", CardReading.Effect.Speak(1), reading.play())
            assertEquals("$event", CardReading.Phase.Reading, reading.phase)
        }
    }

    @Test fun aLineEndingAfterStopOrPauseOrAJumpIsLetGo() {
        val reading = started()
        reading.jump(2)
        assertEquals(CardReading.Effect.None, reading.finished(0))
        assertEquals(2, reading.index)
        reading.pause()
        assertEquals(CardReading.Effect.None, reading.finished(2))
        reading.play()
        reading.apply(CardReading.Event.Stop)
        assertEquals(CardReading.Effect.None, reading.finished(2))
        assertEquals(CardReading.Phase.Idle, reading.phase)
    }

    @Test fun backAndForwardStepALineAndStayInsideTheCard() {
        val reading = started()
        assertEquals(CardReading.Effect.None, reading.back())
        assertEquals(CardReading.Effect.Speak(1), reading.forward())
        assertEquals(CardReading.Effect.Speak(2), reading.forward())
        assertEquals(CardReading.Effect.None, reading.forward())
        assertEquals(CardReading.Effect.Speak(1), reading.back())
    }

    @Test fun aStepWhilePausedMovesTheLineAndWaitsForPlay() {
        val reading = started()
        reading.pause()
        assertEquals(CardReading.Effect.None, reading.forward())
        assertEquals(1, reading.index)
        assertEquals(CardReading.Effect.Speak(1), reading.play())
    }

    @Test fun speedCyclesThroughTheStripsFourStepsAndRestartsTheLineBeingSaid() {
        val reading = started()
        val seen = (0 until 4).map {
            assertEquals(CardReading.Effect.Speak(0), reading.cycleSpeed())
            reading.speed
        }
        assertEquals(listOf(1.25, 1.5, 2.0, 1.0), seen)
    }

    @Test fun startingAgainReplacesTheReadingAndEventsWhileIdleDoNothing() {
        val reading = started()
        assertEquals(CardReading.Effect.Speak(0), reading.start("c2", listOf("Other"), enabled = true))
        assertEquals("c2", reading.card)
        assertEquals(listOf("Other"), reading.lines)
        reading.apply(CardReading.Event.Stop)
        assertEquals(CardReading.Effect.None, reading.apply(CardReading.Event.Stop))
        assertEquals(CardReading.Effect.None, reading.pause())
        assertEquals(CardReading.Effect.None, reading.play())
    }

    // The switch: on until a person turns it off (docs/ios.md, "Reading a card aloud")

    @Test fun readCardsAloudStartsOnAndKeepsAPersonsOff() {
        val kept = mutableMapOf<String, String?>()
        val saved = object : PhoneSaved {
            override fun read(key: String): String? = kept[key]
            override fun write(key: String, value: String?) { kept[key] = value }
        }
        assertTrue(CardReadSetting.saved(saved))
        CardReadSetting.save(false, saved)
        assertFalse(CardReadSetting.saved(saved))
        CardReadSetting.save(true, saved)
        assertTrue(CardReadSetting.saved(saved))
    }

    // The Read my card shortcut (INA-167: "Siri says reading is off while the switch is off"; Android's launcher shortcut answers the same)

    @Test fun theShortcutSaysOffBeforeAnythingElseAndReadsTheFirstWaitingCardWhenOn() {
        assertEquals(CardReadAsk.Outcome.Off, CardReadAsk.outcome(enabled = false, joined = true, firstCard = "card-1"))
        assertEquals(CardReadAsk.Outcome.Off, CardReadAsk.outcome(enabled = false, joined = false, firstCard = null))
        assertEquals(CardReadAsk.Outcome.NotJoined, CardReadAsk.outcome(enabled = true, joined = false, firstCard = null))
        assertEquals(CardReadAsk.Outcome.None, CardReadAsk.outcome(enabled = true, joined = true, firstCard = null))
        assertEquals(CardReadAsk.Outcome.Read("card-1"), CardReadAsk.outcome(enabled = true, joined = true, firstCard = "card-1"))
    }

    @Test fun anAskStartsOnlyTheAskedCardAndOnlyWithinFifteenSeconds() {
        val asked = 1_000_000_000L
        assertTrue(CardReadAsk.starts("card-1", "card-1", asked, asked + 14_000))
        assertFalse(CardReadAsk.starts("card-1", "card-1", asked, asked + 16_000))
        assertFalse(CardReadAsk.starts("card-2", "card-1", asked, asked + 1_000))
        assertTrue(CardReadAsk.expired(asked, asked + 16_000))
        assertFalse(CardReadAsk.expired(asked, asked + 14_000))
    }
}
