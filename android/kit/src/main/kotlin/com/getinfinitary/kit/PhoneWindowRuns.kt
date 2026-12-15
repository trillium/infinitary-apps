package com.getinfinitary.kit

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive

/** A card's button a window run presses: the card, and the action's id, or none for a note's own Done. */
data class PhoneRunButton(val kind: Kind, val card: String, val action: String?) {
    enum class Kind { Done, Decline }
}

/** What a go-to move came to: it went, there is nothing by that name, or the phone cannot take it now, in words. */
sealed class PhoneRunGo {
    data object Went : PhoneRunGo()
    data object None : PhoneRunGo()
    data class Refused(val words: String) : PhoneRunGo()
}

/**
 * What the phone's own screens give a window run (`window-run-phone`): where Home stands and the moves its pager and
 * buttons already make. The app implements it once; a test stands in for it. This phone has Home's row of cards only,
 * so the commands for tasks, a record's tabs and the message box are not on it (`PhoneWindowRun.Command.android`).
 */
interface PhoneRunScreen {
    /** The cards Home pages through, in order, and the one in front. */
    val openCards: List<String>
    val frontCard: String?
    /** Why the phone cannot change anything now, null when it can. */
    val changeRefusal: String?
    /** Whether a card by this id exists on the phone, on Home or put aside, so a name it does not know is told from a card it cannot show. */
    fun canShow(card: String): Boolean
    fun page(delta: Int)
    fun show(card: String): PhoneRunGo
    /** The front card's button of this kind, null when it has none. */
    fun button(kind: PhoneRunButton.Kind): PhoneRunButton?
    /** Presses it as its tap does; the refusal in words, null once pressed. */
    fun press(button: PhoneRunButton): String?
}

/** Which of a card's buttons the window commands Done and Decline press: the ones a tap on them sends. */
object PhoneRunButtons {
    private const val APP_DECLINE = "app-decline"
    private const val MERGE_NOT_NOW = "not-now"

    /** The footer's order: quiet actions first, then other choices, defaults last (`footerGroups.ts`). */
    private fun footerOrder(card: PhoneCard): List<JsonElement> {
        val quiet = card.actions.filter { it["variant"].text == "ghost" }
        val choices = card.actions.filter { it["variant"].text != "ghost" }
        return quiet + choices.filter { !it["default"].flag } + choices.filter { it["default"].flag }
    }

    fun button(kind: PhoneRunButton.Kind, card: PhoneCard): PhoneRunButton? {
        if (card.isPast) return null
        return when (kind) {
            PhoneRunButton.Kind.Done ->
                if (card.actions.isEmpty() && card.value["noteDone"]["label"].text != null) PhoneRunButton(kind, card.id, null) else null
            PhoneRunButton.Kind.Decline -> {
                val others = footerOrder(card).filter { !it["default"].flag }
                val merge = card.actions.any { it["effect"]["kind"].text == "merge" }
                val no = others.firstOrNull { it["declines"].flag }
                    ?: others.firstOrNull { it["id"].text == APP_DECLINE }
                    ?: if (merge) others.firstOrNull { it["id"].text == MERGE_NOT_NOW } else null
                // A tap on any footer button sends it as `act`, so a button with an effect on the computer is pressed too.
                val id = no?.get("id").text
                if (id == null) null else PhoneRunButton(kind, card.id, id)
            }
        }
    }
}

/**
 * The phone's answer to `inf:window:run` and `inf:window:commands`: the commands this phone's screens have, each done
 * through the move their button makes, and every other id answered in words that it is not on the phone. The
 * iPhone's `PhoneWindowRuns` shares the command table and the words, generated from `windowRun.ts`; it differs in
 * bringing a put-aside card back, and in refusing a Decline that opens something on the computer, which Android presses.
 */
class PhoneWindowRuns(private val commands: List<PhoneWindowRun.Command> = PhoneWindowRun.commands.filter { it.android }) {
    @Volatile var screen: PhoneRunScreen? = null

    fun answer(channel: String, args: List<JsonElement>): JsonElement {
        if (channel == "inf:window:commands") return list()
        val id = args.getOrNull(0).text ?: return result(false, PhoneWindowRun.notOnPhone.replace("{command}", ""))
        return run(id, target = args.getOrNull(3).text, dry = args.getOrNull(4).flag)
    }

    private fun list(): JsonElement = PhoneJson.obj("commands" to JsonArray(commands.map { command ->
        PhoneJson.obj(
            "id" to JsonPrimitive(command.id), "label" to JsonPrimitive(command.label),
            "refusal" to refusal(command)?.let(::JsonPrimitive), "takes" to command.takes?.let(::JsonPrimitive),
        )
    }))

    private fun run(id: String, target: String?, dry: Boolean): JsonElement {
        val command = commands.firstOrNull { it.id == id }
            ?: return result(false, PhoneWindowRun.notOnPhone.replace("{command}", id))
        val screen = screen ?: return result(false, PhoneWindowRun.notRun.replace("{command}", id))
        if (dry) return dryRun(command, screen)
        if (target != null && command.takes == null) {
            return result(false, PhoneWindowRun.takesNoTarget.replace("{command}", id), why = "unknown")
        }
        if (target != null) {
            if (!screen.canShow(target)) return result(false, PhoneWindowRun.noTarget.replace("{target}", target), why = "unknown")
            return when (val went = screen.show(target)) {
                PhoneRunGo.Went -> result(true, PhoneWindowRun.ran)
                PhoneRunGo.None -> result(false, PhoneWindowRun.noTarget.replace("{target}", target), why = "unknown")
                is PhoneRunGo.Refused -> result(false, went.words.replace("{command}", id).replace("{target}", target))
            }
        }
        refusal(command)?.let { return result(false, it) }
        when (command.does) {
            PhoneWindowRun.Action.NEXT_CARD -> screen.page(1)
            PhoneWindowRun.Action.PREVIOUS_CARD -> screen.page(-1)
            PhoneWindowRun.Action.GO_TO_CARD ->
                return result(false, PhoneWindowRun.needsTarget.replace("{command}", id).replace("{what}", PhoneWindowRun.targetCard))
            PhoneWindowRun.Action.DONE, PhoneWindowRun.Action.DECLINE -> {
                val button = screen.button(kindOf(command)) ?: return result(false, PhoneWindowRun.notRun.replace("{command}", id))
                screen.press(button)?.let { return result(false, it.replace("{command}", id)) }
            }
            else -> return result(false, PhoneWindowRun.notOnPhone.replace("{command}", id))
        }
        return result(true, PhoneWindowRun.ran)
    }

    private fun dryRun(command: PhoneWindowRun.Command, screen: PhoneRunScreen): JsonElement {
        if (command.does != PhoneWindowRun.Action.DONE && command.does != PhoneWindowRun.Action.DECLINE) {
            return result(false, PhoneWindowRun.notAPress.replace("{command}", command.id))
        }
        refusal(command)?.let { return result(false, it) }
        val button = screen.button(kindOf(command)) ?: return result(false, PhoneWindowRun.notRun.replace("{command}", command.id))
        return PhoneJson.obj(
            "ran" to JsonPrimitive(false), "message" to JsonPrimitive(PhoneWindowRun.wouldPress),
            "press" to PhoneJson.obj("card" to JsonPrimitive(button.card), "action" to button.action?.let(::JsonPrimitive)),
        )
    }

    private fun kindOf(command: PhoneWindowRun.Command) =
        if (command.does == PhoneWindowRun.Action.DONE) PhoneRunButton.Kind.Done else PhoneRunButton.Kind.Decline

    /** Why a command cannot run now, in words, or null; a go-to command's place is named by the run, not here. */
    private fun refusal(command: PhoneWindowRun.Command): String? {
        val screen = screen ?: return PhoneWindowRun.notRun.replace("{command}", command.id)
        return when (command.does) {
            PhoneWindowRun.Action.NEXT_CARD, PhoneWindowRun.Action.PREVIOUS_CARD ->
                if (screen.openCards.isEmpty()) PhoneWindowRun.noCardShown
                else if (screen.openCards.size > 1) null else PhoneWindowRun.noOtherCard
            PhoneWindowRun.Action.GO_TO_CARD -> null
            PhoneWindowRun.Action.DONE, PhoneWindowRun.Action.DECLINE -> {
                val kind = kindOf(command)
                if (screen.frontCard == null) PhoneWindowRun.noCardShown
                else if (screen.button(kind) == null) {
                    PhoneWindowRun.noButton.replace("{button}", if (kind == PhoneRunButton.Kind.Done) "Done" else "Decline")
                } else screen.changeRefusal
            }
            else -> PhoneWindowRun.notOnPhone.replace("{command}", command.id)
        }
    }

    private fun result(ran: Boolean, message: String, why: String? = null): JsonElement =
        PhoneJson.obj("ran" to JsonPrimitive(ran), "message" to JsonPrimitive(message), "why" to why?.let(::JsonPrimitive))
}

/**
 * Home as the app shows it, for a window run: the cards the stage holds, the row that pages them while one shows, and
 * every card the phone knows, so a card put aside is told from a name it has never heard. The app sets `row` while its
 * row of cards is drawn, which an empty stage replaces with the crew scene.
 */
class PhoneRunHome(private val known: () -> List<PhoneCard>, private val canChange: () -> Boolean) : PhoneRunScreen {
    /** The row of cards: the card in front, the pager's move, its jump to a card, and the shown card's button press. */
    class Row(val front: () -> String?, val page: (Int) -> Unit, val show: (String) -> Unit, val press: (PhoneRunButton) -> String?)

    @Volatile var row: Row? = null

    override val openCards: List<String> get() = stage(known()).map { it.id }
    override val frontCard: String? get() = row?.front()
    override val changeRefusal: String? get() = if (canChange()) null else PhoneWindowRun.outOfReach
    override fun canShow(card: String) = known().any { it.id == card }
    override fun page(delta: Int) { row?.page(delta) }
    override fun show(card: String): PhoneRunGo {
        if (openCards.none { it == card }) return PhoneRunGo.Refused(PhoneWindowRun.notOnHome)
        val row = row ?: return PhoneRunGo.Refused(PhoneWindowRun.notRun)
        row.show(card)
        return PhoneRunGo.Went
    }
    override fun button(kind: PhoneRunButton.Kind): PhoneRunButton? {
        val front = frontCard ?: return null
        return known().firstOrNull { it.id == front }?.let { PhoneRunButtons.button(kind, it) }
    }
    /** Null means the button was pressed; a refusal says why it was not. */
    override fun press(button: PhoneRunButton): String? {
        val row = row?.takeIf { it.front() == button.card } ?: return PhoneWindowRun.notRun
        return row.press(button)
    }

    companion object {
        /** The stage's rule: cards awaiting their author leave it unless sent back, and cards put aside wait on their task's row. */
        fun stage(cards: List<PhoneCard>): List<PhoneCard> =
            cards.filter { (it.awaiting == null || it.sentBackAt != null) && !it.minimized && !it.isPast }
    }
}
