package com.getinfinitary.kit

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import kotlinx.coroutines.runBlocking
import org.junit.Test

/** FORK-446: the phone answers the first mate's screen commands through the moves its pager and buttons make. */
class PhoneWindowRunsTest {
    private class Screen : PhoneRunScreen {
        override var openCards = listOf("a", "b", "c")
        override var frontCard: String? = "a"
        override var changeRefusal: String? = null
        val moves = mutableListOf<String>()
        val buttons = mutableMapOf(
            PhoneRunButton.Kind.Done to PhoneRunButton(PhoneRunButton.Kind.Done, "a", null),
            PhoneRunButton.Kind.Decline to PhoneRunButton(PhoneRunButton.Kind.Decline, "a", "later"),
        )
        override var record: PhoneRunRecord? = PhoneRunRecord("t1", listOf("info", "cards", "files"), "info")
        override var messageBoxAvailable = true
        override fun canShow(card: String) = card in openCards
        override suspend fun showTask(key: String): PhoneRunGo { moves += "task $key"; return if (key == "none") PhoneRunGo.None else PhoneRunGo.Went }
        override fun showTab(tab: String) { moves += "tab $tab" }
        override fun focusMessageBox() { moves += "message box" }
        override fun page(delta: Int) { moves += "page $delta" }
        override fun show(card: String): PhoneRunGo { moves += "card $card"; return PhoneRunGo.Went }
        override fun button(kind: PhoneRunButton.Kind) = buttons[kind]
        override fun press(button: PhoneRunButton): String? { moves += "press ${button.card} ${button.action ?: "-"}"; return null }
    }

    private fun card(idText: String, vararg fields: Pair<String, JsonElement>) = PhoneCard.read(PhoneJson.obj(
        "id" to id(idText), "title" to id("Merge it"), "author" to id("crewmate"), "body" to id("<p>x</p>"), "actions" to JsonArray(emptyList()),
    ).let { PhoneJson.obj(*(it.entries.map { e -> e.key to e.value }.toTypedArray()), *fields) })
    private fun card(vararg fields: Pair<String, JsonElement>) = card("c1", *fields)

    private fun home(cards: List<PhoneCard>, front: String? = cards.firstOrNull()?.id) = PhoneRunHome(
        known = { cards }, canChange = { true }, board = { null }, readClosedRows = {},
    ).also { home -> home.stage = { cards.filter { !it.minimized } }; home.front = { front } }

    private val screen = Screen()
    private val runs = PhoneWindowRuns().also { it.screen = screen }
    private fun run(vararg args: JsonElement) = runBlocking { runs.answer("inf:window:run", args.toList()) }
    private fun id(id: String) = JsonPrimitive(id)

    @Test fun nextAndPreviousPageTheCards() {
        assertEquals(true, run(id("cards.next"))["ran"].flag)
        assertEquals(true, run(id("cards.previous"))["ran"].flag)
        assertEquals(listOf("page 1", "page -1"), screen.moves)
    }

    @Test fun goToATaskOpensItsRecordAndAnUnknownKeyIsUnknown() {
        assertEquals(true, run(id("tasks.go-to"), JsonPrimitive(false), id("here"), id("FORK-1"))["ran"].flag)
        assertEquals("unknown", run(id("tasks.go-to"), JsonPrimitive(false), id("here"), id("none"))["why"].text)
        assertEquals(listOf("task FORK-1", "task none"), screen.moves)
    }

    @Test fun theRecordsTabsAreShownAndSteppedAndAMissingOneIsRefused() {
        assertEquals(true, run(id("cards.show-files"))["ran"].flag)
        assertEquals(true, run(id("cards.next-tab"))["ran"].flag)
        assertEquals(true, run(id("cards.previous-tab"))["ran"].flag)
        assertEquals(listOf("tab files", "tab cards", "tab files"), screen.moves)
        assertEquals(PhoneWindowRun.noTab.replace("{tab}", "crewmate"), run(id("cards.show-crewmate"))["message"].text)
        screen.record = null
        assertEquals(PhoneWindowRun.noRecord, run(id("cards.show-info"))["message"].text)
    }

    @Test fun theMessageBoxIsFocusedOrRefused() {
        assertEquals(true, run(id("focus.main-message"))["ran"].flag)
        screen.messageBoxAvailable = false
        assertEquals(PhoneWindowRun.noMessageBox, run(id("focus.main-message"))["message"].text)
        assertEquals(listOf("message box"), screen.moves)
    }

    @Test fun goToACardNamesItAndAnUnknownOneIsRefusedAsUnknown() {
        assertEquals(true, run(id("cards.go-to"), JsonPrimitive(false), id("here"), id("c"))["ran"].flag)
        assertEquals("unknown", run(id("cards.go-to"), JsonPrimitive(false), id("here"), id("zz"))["why"].text)
        assertEquals(listOf("card c"), screen.moves)
    }

    @Test fun aCardThePhoneCannotShowAnswersWhyNotThatItIsUnknown() {
        val cards = listOf(card("a"), card("w", "awaiting" to id("crewmate")), card("p", "minimized" to JsonPrimitive(true)))
        val shown = mutableListOf<String>()
        var reach = false
        val home = PhoneRunHome(known = { cards }, canChange = { reach }, board = { null }, readClosedRows = {})
            .also { h -> h.stage = { cards.filter { !it.minimized } }; h.showCard = { shown += it.id } }
        val rows = PhoneWindowRuns().also { it.screen = home }
        fun goTo(card: String) = runBlocking { rows.answer("inf:window:run", listOf(id("cards.go-to"), JsonPrimitive(false), id("here"), id(card))) }
        assertEquals(PhoneWindowRun.notOnHome.replace("{target}", "w"), goTo("w")["message"].text)
        assertEquals(PhoneWindowRun.outOfReach, goTo("p")["message"].text)
        assertNull(goTo("p")["why"].text)
        assertEquals(emptyList<String>(), shown)
        reach = true
        assertEquals(true, goTo("p")["ran"].flag)
        assertEquals(listOf("p"), shown)
    }

    @Test fun aMaximizedCardLeavesNoMessageBoxToFocus() {
        var drawn = false
        var focused = 0
        val home = home(listOf(card("a"))).also { it.messageBox = { drawn }; it.focusMessage = { focused++ } }
        val rows = PhoneWindowRuns().also { it.screen = home }
        fun ask() = runBlocking { rows.answer("inf:window:run", listOf(id("focus.main-message"))) }
        assertEquals(PhoneWindowRun.noMessageBox, ask()["message"].text)
        assertEquals(0, focused)
        drawn = true
        assertEquals(true, ask()["ran"].flag)
        assertEquals(1, focused)
    }

    @Test fun anEmptyHomeSaysNoCardIsShownAndAnUnknownNameIsUnknown() {
        val home = home(emptyList())
        val rows = PhoneWindowRuns().also { it.screen = home }
        assertEquals(PhoneWindowRun.noCardShown, runBlocking { rows.answer("inf:window:run", listOf(id("cards.next"))) }["message"].text)
        assertEquals("unknown", runBlocking { rows.answer("inf:window:run", listOf(id("cards.go-to"), JsonPrimitive(false), id("here"), id("zz"))) }["why"].text)
        val list = runBlocking { rows.answer("inf:window:commands", emptyList()) }["commands"].list
        assertEquals(PhoneWindowRun.noCardShown, list.first { it["id"].text == "cards.done" }["refusal"].text)
    }

    @Test fun aFrontThatLagsAShownCardIsStillTheCardJustSent() {
        val note = card("b", "noteDone" to PhoneJson.obj("label" to id("Got it")))
        val cards = listOf(card("a"), note, card("c"))
        val shown = mutableListOf<String>()
        val home = home(cards, front = "a").also { it.showCard = { c -> shown += c.id } }
        val rows = PhoneWindowRuns().also { it.screen = home }
        fun ask(vararg words: JsonElement) = runBlocking { rows.answer("inf:window:run", words.toList()) }
        assertEquals(true, ask(id("cards.next"))["ran"].flag)
        // Home has not redrawn: the card in front is still a, yet a Done meets the note just sent.
        assertEquals(PhoneWindowRun.notRun.replace("{command}", "cards.done"), ask(id("cards.done"))["message"].text)
        assertEquals(true, ask(id("cards.next"))["ran"].flag)
        assertEquals(listOf("b", "c"), shown)
    }

    @Test fun aRowNotDrawnYetIsTryAgainNotAMissingButton() {
        val home = home(listOf(card("a", "noteDone" to PhoneJson.obj("label" to id("Got it")), "actions" to JsonArray(emptyList()))), front = "a")
        val rows = PhoneWindowRuns().also { it.screen = home }
        assertEquals("cards.done could not run just now, so nothing was done. Try again.", runBlocking { rows.answer("inf:window:run", listOf(id("cards.done"))) }["message"].text)
    }

    @Test fun aPressedButtonAnswersRanThroughTheHomeRow() {
        val home = home(listOf(card("a", "noteDone" to PhoneJson.obj("label" to id("Got it")), "actions" to JsonArray(emptyList()))), front = "a")
        val rows = PhoneWindowRuns().also { it.screen = home }
        val pressed = mutableListOf<String>()
        home.pressShown = { pressed += it.card; null }
        val answer = runBlocking { rows.answer("inf:window:run", listOf(id("cards.done"))) }
        assertEquals(true, answer["ran"].flag)
        assertEquals(listOf("a"), pressed)
    }

    @Test fun doneAndDeclinePressTheShownCardsButtonsAndAPhoneOutOfReachRefuses() {
        run(id("cards.done")); run(id("cards.decline"))
        assertEquals(listOf("press a -", "press a later"), screen.moves)
        screen.changeRefusal = PhoneWindowRun.outOfReach
        assertEquals(PhoneWindowRun.outOfReach, run(id("cards.done"))["message"].text)
        assertEquals(2, screen.moves.size)
    }

    @Test fun aDryRunNamesTheButtonAndPressesNothing() {
        val dry = run(id("cards.decline"), JsonPrimitive(false), id("here"), JsonNull, JsonPrimitive(true))
        assertEquals(false, dry["ran"].flag)
        assertEquals("would press", dry["message"].text)
        assertEquals("later", dry["press"]["action"].text)
        assertEquals(emptyList<String>(), screen.moves)
    }

    @Test fun theListHoldsEveryPhoneCommandAndSaysWhatARunWouldRefuse() {
        screen.openCards = emptyList(); screen.frontCard = null
        val rows = runBlocking { runs.answer("inf:window:commands", emptyList()) }["commands"].list
        assertEquals(PhoneWindowRun.commands.map { it.id }, rows.map { it["id"].text })
        assertEquals(PhoneWindowRun.noCardShown, rows.first { it["id"].text == "cards.next" }["refusal"].text)
    }

    @Test fun aSecretsCardsDeclineButtonIsPressedAsATapSendsIt() {
        val secrets = card("actions" to JsonArray(listOf(
            PhoneJson.obj("id" to id("save"), "default" to JsonPrimitive(true)),
            PhoneJson.obj("id" to id("dont-save"), "declines" to JsonPrimitive(true),
                "effect" to PhoneJson.obj("kind" to id("host"), "op" to id("secrets-decision"))),
        )))
        assertEquals("dont-save", PhoneRunButtons.button(PhoneRunButton.Kind.Decline, secrets)?.action)
    }

    @Test fun declineIsTheNoButtonAndDoneIsOnlyANotesOwn() {
        val merge = card("actions" to JsonArray(listOf(
            PhoneJson.obj("id" to id("merge"), "default" to JsonPrimitive(true)),
            PhoneJson.obj("id" to id("later"), "declines" to JsonPrimitive(true)),
        )))
        assertEquals("later", PhoneRunButtons.button(PhoneRunButton.Kind.Decline, merge)?.action)
        assertNull(PhoneRunButtons.button(PhoneRunButton.Kind.Done, merge))
        val note = card("actions" to JsonArray(emptyList()), "noteDone" to PhoneJson.obj("label" to id("Got it")))
        assertEquals("c1", PhoneRunButtons.button(PhoneRunButton.Kind.Done, note)?.card)
        assertNull(PhoneRunButtons.button(PhoneRunButton.Kind.Decline, note))
    }
}
