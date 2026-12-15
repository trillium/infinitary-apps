package com.getinfinitary.kit

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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
        override fun canShow(card: String) = card in openCards
        override fun page(delta: Int) { moves += "page $delta" }
        override fun show(card: String): PhoneRunGo { moves += "card $card"; return PhoneRunGo.Went }
        override fun button(kind: PhoneRunButton.Kind) = buttons[kind]
        override fun press(button: PhoneRunButton): String? { moves += "press ${button.card} ${button.action ?: "-"}"; return null }
    }

    private fun card(idText: String, vararg fields: Pair<String, JsonElement>) = PhoneCard.read(PhoneJson.obj(
        "id" to id(idText), "title" to id("Merge it"), "author" to id("crewmate"), "body" to id("<p>x</p>"), "actions" to JsonArray(emptyList()),
    ).let { PhoneJson.obj(*(it.entries.map { e -> e.key to e.value }.toTypedArray()), *fields) })
    private fun card(vararg fields: Pair<String, JsonElement>) = card("c1", *fields)

    private val screen = Screen()
    private val runs = PhoneWindowRuns().also { it.screen = screen }
    private fun run(vararg args: JsonElement) = runs.answer("inf:window:run", args.toList())
    private fun id(id: String) = JsonPrimitive(id)

    @Test fun nextAndPreviousPageTheCards() {
        assertEquals(true, run(id("cards.next"))["ran"].flag)
        assertEquals(true, run(id("cards.previous"))["ran"].flag)
        assertEquals(listOf("page 1", "page -1"), screen.moves)
    }

    @Test fun aCommandOnlyTheIphoneHasIsNotOnThisPhone() {
        val answer = run(id("tasks.go-to"), JsonPrimitive(false), id("here"), id("FORK-1"))
        assertEquals(false, answer["ran"].flag)
        assertEquals("tasks.go-to is not on the phone.", answer["message"].text)
        assertEquals(emptyList<String>(), screen.moves)
    }

    @Test fun goToACardNamesItAndAnUnknownOneIsRefusedAsUnknown() {
        assertEquals(true, run(id("cards.go-to"), JsonPrimitive(false), id("here"), id("c"))["ran"].flag)
        assertEquals("unknown", run(id("cards.go-to"), JsonPrimitive(false), id("here"), id("zz"))["why"].text)
        assertEquals(listOf("card c"), screen.moves)
    }

    @Test fun aCardThePhoneCannotShowAnswersWhyNotThatItIsUnknown() {
        val home = PhoneRunHome(known = { listOf(card("a"), card("p", "minimized" to JsonPrimitive(true))) }, canChange = { true })
        val rows = PhoneWindowRuns().also { it.screen = home }
        val answer = rows.answer("inf:window:run", listOf(id("cards.go-to"), JsonPrimitive(false), id("here"), id("p")))
        assertEquals(false, answer["ran"].flag)
        assertNull(answer["why"].text)
        assertEquals(PhoneWindowRun.notOnHome.replace("{target}", "p"), answer["message"].text)
    }

    @Test fun anEmptyHomeSaysNoCardIsShownAndAnUnknownNameIsUnknown() {
        val home = PhoneRunHome(known = { emptyList() }, canChange = { true })
        val rows = PhoneWindowRuns().also { it.screen = home }
        assertEquals(PhoneWindowRun.noCardShown, rows.answer("inf:window:run", listOf(id("cards.next")))["message"].text)
        assertEquals("unknown", rows.answer("inf:window:run", listOf(id("cards.go-to"), JsonPrimitive(false), id("here"), id("zz")))["why"].text)
        val list = rows.answer("inf:window:commands", emptyList())["commands"].list
        assertEquals(PhoneWindowRun.noCardShown, list.first { it["id"].text == "cards.done" }["refusal"].text)
    }

    @Test fun aRowNotDrawnYetIsTryAgainNotAMissingButton() {
        val home = PhoneRunHome(known = { listOf(card("a", "noteDone" to PhoneJson.obj("label" to id("Got it")), "actions" to JsonArray(emptyList()))) }, canChange = { true })
        val rows = PhoneWindowRuns().also { it.screen = home }
        home.row = PhoneRunHome.Row(front = { "a" }, page = {}, show = {}, press = { PhoneWindowRun.notRun })
        assertEquals("cards.done could not run just now, so nothing was done. Try again.", rows.answer("inf:window:run", listOf(id("cards.done")))["message"].text)
    }

    @Test fun aPressedButtonAnswersRanThroughTheHomeRow() {
        val home = PhoneRunHome(known = { listOf(card("a", "noteDone" to PhoneJson.obj("label" to id("Got it")), "actions" to JsonArray(emptyList()))) }, canChange = { true })
        val rows = PhoneWindowRuns().also { it.screen = home }
        val pressed = mutableListOf<String>()
        home.row = PhoneRunHome.Row(front = { "a" }, page = {}, show = {}, press = { pressed += it.card; null })
        val answer = rows.answer("inf:window:run", listOf(id("cards.done")))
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

    @Test fun theListHoldsOnlyWhatThisPhoneHasAndSaysWhatARunWouldRefuse() {
        screen.openCards = emptyList(); screen.frontCard = null
        val rows = runs.answer("inf:window:commands", emptyList())["commands"].list
        assertEquals(listOf("cards.next", "cards.previous", "cards.go-to", "cards.done", "cards.decline"), rows.map { it["id"].text })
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
