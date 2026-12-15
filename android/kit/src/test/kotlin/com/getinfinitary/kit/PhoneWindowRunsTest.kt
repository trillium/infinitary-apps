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
        override fun show(card: String) { moves += "card $card" }
        override fun button(kind: PhoneRunButton.Kind) = buttons[kind]
        override fun press(button: PhoneRunButton): String? { moves += "press ${button.card} ${button.action ?: "-"}"; return null }
    }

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

    @Test fun declineIsTheNoButtonAndDoneIsOnlyANotesOwn() {
        fun card(vararg fields: Pair<String, JsonElement>) = PhoneCard.read(PhoneJson.obj(
            "id" to id("c1"), "title" to id("Merge it"), "author" to id("crewmate"), "body" to id("<p>x</p>"), *fields,
        ))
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
