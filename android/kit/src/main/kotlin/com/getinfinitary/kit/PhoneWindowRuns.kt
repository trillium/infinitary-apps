package com.getinfinitary.kit

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.coroutines.delay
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

/** The task record the phone shows: its task, its tabs in the strip's order, and the one open. */
data class PhoneRunRecord(val task: String, val tabs: List<String>, val shown: String)

/**
 * What the phone's own screens give a window run (`window-run-phone`): where Home stands and the moves its pager,
 * links and buttons already make. The app implements it once; a test stands in for it.
 */
interface PhoneRunScreen {
    /** The cards Home pages through, in order, and the one in front. */
    val openCards: List<String>
    val frontCard: String?
    /** The task record shown, null when none is. */
    val record: PhoneRunRecord?
    /** Whether Home's message box can be brought forward to type in. */
    val messageBoxAvailable: Boolean
    /** Why the phone cannot change anything now, null when it can. */
    val changeRefusal: String?
    /** Whether a card by this id exists on the phone, on Home or put aside, so a name it does not know is told from a card it cannot show. */
    fun canShow(card: String): Boolean
    fun page(delta: Int)
    /** Brings the card to Home's front as a link to it does, which brings a put-aside card back first. */
    fun show(card: String): PhoneRunGo
    /** A task by its key or its id, as a link to it opens its record, after reading the closed rows the board left out. */
    suspend fun showTask(key: String): PhoneRunGo
    fun showTab(tab: String)
    fun focusMessageBox()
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
 * The phone's answer to `inf:window:run` and `inf:window:commands`: the commands its screens have, each done through
 * the move their button or link makes, and every other id answered in words that it is not on the phone. The
 * iPhone's `PhoneWindowRuns` shares the command table and the words, generated from `windowRun.ts`; it differs in
 * refusing a Decline that opens something on the computer, which Android presses.
 */
class PhoneWindowRuns(private val commands: List<PhoneWindowRun.Command> = PhoneWindowRun.commands) {
    @Volatile var screen: PhoneRunScreen? = null

    suspend fun answer(channel: String, args: List<JsonElement>): JsonElement {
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

    private suspend fun run(id: String, target: String?, dry: Boolean): JsonElement {
        val command = commands.firstOrNull { it.id == id }
            ?: return result(false, PhoneWindowRun.notOnPhone.replace("{command}", id))
        val screen = screen ?: return result(false, PhoneWindowRun.notRun.replace("{command}", id))
        if (dry) return dryRun(command, screen)
        if (target != null && command.takes == null) {
            return result(false, PhoneWindowRun.takesNoTarget.replace("{command}", id), why = "unknown")
        }
        if (target != null) {
            when (command.does) {
                PhoneWindowRun.Action.GO_TO_CARD -> {
                    if (!screen.canShow(target)) return result(false, PhoneWindowRun.noTarget.replace("{target}", target), why = "unknown")
                    refused(screen.show(target), PhoneWindowRun.noTarget, target, id)?.let { return it }
                }
                PhoneWindowRun.Action.GO_TO_TASK -> refused(screen.showTask(target), PhoneWindowRun.noTask, target, id)?.let { return it }
                else -> {}
            }
            return result(true, PhoneWindowRun.ran)
        }
        refusal(command)?.let { return result(false, it) }
        when (command.does) {
            PhoneWindowRun.Action.NEXT_CARD -> screen.page(1)
            PhoneWindowRun.Action.PREVIOUS_CARD -> screen.page(-1)
            PhoneWindowRun.Action.GO_TO_CARD ->
                return result(false, PhoneWindowRun.needsTarget.replace("{command}", id).replace("{what}", PhoneWindowRun.targetCard))
            PhoneWindowRun.Action.GO_TO_TASK ->
                return result(false, PhoneWindowRun.needsTarget.replace("{command}", id).replace("{what}", PhoneWindowRun.targetTask))
            PhoneWindowRun.Action.SHOW_INFO, PhoneWindowRun.Action.SHOW_CARDS, PhoneWindowRun.Action.SHOW_FILES,
            PhoneWindowRun.Action.SHOW_ACTIVITY, PhoneWindowRun.Action.SHOW_CREWMATE -> screen.showTab(tabOf(command.does).orEmpty())
            PhoneWindowRun.Action.NEXT_TAB, PhoneWindowRun.Action.PREVIOUS_TAB -> {
                val record = screen.record
                val at = record?.tabs?.indexOf(record.shown) ?: -1
                if (record != null && at >= 0) {
                    val step = if (command.does == PhoneWindowRun.Action.NEXT_TAB) 1 else -1
                    screen.showTab(record.tabs[(at + step + record.tabs.size) % record.tabs.size])
                }
            }
            PhoneWindowRun.Action.MESSAGE_BOX -> screen.focusMessageBox()
            PhoneWindowRun.Action.DONE, PhoneWindowRun.Action.DECLINE -> {
                val button = screen.button(kindOf(command)) ?: return result(false, PhoneWindowRun.notRun.replace("{command}", id))
                screen.press(button)?.let { return result(false, it.replace("{command}", id)) }
            }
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

    private fun tabOf(does: PhoneWindowRun.Action): String? = when (does) {
        PhoneWindowRun.Action.SHOW_INFO -> "info"
        PhoneWindowRun.Action.SHOW_CARDS -> "cards"
        PhoneWindowRun.Action.SHOW_FILES -> "files"
        PhoneWindowRun.Action.SHOW_ACTIVITY -> "activity"
        PhoneWindowRun.Action.SHOW_CREWMATE -> "crewmate"
        else -> null
    }

    /** Why a command cannot run now, in words, or null; a go-to command's place is named by the run, not here. */
    private fun refusal(command: PhoneWindowRun.Command): String? {
        val screen = screen ?: return PhoneWindowRun.notRun.replace("{command}", command.id)
        return when (command.does) {
            PhoneWindowRun.Action.NEXT_CARD, PhoneWindowRun.Action.PREVIOUS_CARD ->
                if (screen.openCards.isEmpty()) PhoneWindowRun.noCardShown
                else if (screen.openCards.size > 1) null else PhoneWindowRun.noOtherCard
            PhoneWindowRun.Action.GO_TO_CARD, PhoneWindowRun.Action.GO_TO_TASK -> null
            PhoneWindowRun.Action.SHOW_INFO, PhoneWindowRun.Action.SHOW_CARDS, PhoneWindowRun.Action.SHOW_FILES,
            PhoneWindowRun.Action.SHOW_ACTIVITY, PhoneWindowRun.Action.SHOW_CREWMATE -> {
                val record = screen.record ?: return PhoneWindowRun.noRecord
                val tab = tabOf(command.does).orEmpty()
                if (tab in record.tabs) null else PhoneWindowRun.noTab.replace("{tab}", tab)
            }
            PhoneWindowRun.Action.NEXT_TAB, PhoneWindowRun.Action.PREVIOUS_TAB -> {
                val record = screen.record ?: return PhoneWindowRun.noRecord
                if (record.tabs.size > 1) null else PhoneWindowRun.noTab.replace("{tab}", "other")
            }
            PhoneWindowRun.Action.MESSAGE_BOX -> if (screen.messageBoxAvailable) null else PhoneWindowRun.noMessageBox
            PhoneWindowRun.Action.DONE, PhoneWindowRun.Action.DECLINE -> {
                val kind = kindOf(command)
                if (screen.frontCard == null) PhoneWindowRun.noCardShown
                else if (screen.button(kind) == null) {
                    PhoneWindowRun.noButton.replace("{button}", if (kind == PhoneRunButton.Kind.Done) "Done" else "Decline")
                } else screen.changeRefusal
            }
        }
    }

    private fun refused(go: PhoneRunGo, none: String, target: String, id: String): JsonElement? = when (go) {
        PhoneRunGo.Went -> null
        PhoneRunGo.None -> result(false, none.replace("{target}", target), why = "unknown")
        is PhoneRunGo.Refused -> result(false, go.words.replace("{command}", id).replace("{target}", target))
    }

    private fun result(ran: Boolean, message: String, why: String? = null): JsonElement =
        PhoneJson.obj("ran" to JsonPrimitive(ran), "message" to JsonPrimitive(message), "why" to why?.let(::JsonPrimitive))
}

/**
 * Home and the screens over it as the app shows them, for a window run: the cards the stage holds, every card the phone
 * knows so a card put aside is told from a name it has never heard, and the workspace's own moves for Home, Tasks'
 * records and the message box. The workspace registers it beside the call's voice moves, so a command answers on
 * whichever tab shows and with the swipe deck as with the row; each hook is the move a tap or link there makes.
 */
class PhoneRunHome(
    private val known: () -> List<PhoneCard>,
    private val canChange: () -> Boolean,
    private val board: () -> PhoneBoard?,
    private val readClosedRows: () -> Unit,
) : PhoneRunScreen {
    /** What Home pages through, and the card in front of it. */
    @Volatile var stage: () -> List<PhoneCard> = { emptyList() }
    @Volatile var front: () -> String? = { null }
    /** Brings Home forward and turns it to the card, bringing it back from aside or from behind the project focus first. */
    @Volatile var showCard: (PhoneCard) -> Unit = {}
    @Volatile var home: () -> Unit = {}
    @Volatile var openRecord: (String) -> Unit = {}
    @Volatile var shownRecord: () -> PhoneRunRecord? = { null }
    @Volatile var askTab: (task: String, tab: String) -> Unit = { _, _ -> }
    @Volatile var focusMessage: () -> Unit = {}
    /** False while a maximized card leaves the message box undrawn, so a run asking for it hears so instead of setting a flag that fires later. */
    @Volatile var messageBox: () -> Boolean = { true }
    /** The shown card's own press, which answers its refusal in words and null once pressed. */
    @Volatile var pressShown: (PhoneRunButton) -> String? = { PhoneWindowRun.notRun }

    override val openCards: List<String> get() = stage().filter { !it.isPast }.map { it.id }
    /** The card last sent to Home, until Home draws it or a moment passes: the workspace's front follows a redraw, so a Done sent right after next would read the old card. */
    @Volatile private var sent: Pair<String, Long>? = null
    override val frontCard: String? get() {
        val actual = front()
        val last = sent ?: return actual
        if (actual == last.first || System.nanoTime() - last.second > SENT_HOLD_NANOS) { sent = null; return actual }
        return last.first
    }
    private fun send(card: PhoneCard) { sent = card.id to System.nanoTime(); showCard(card) }
    override val record: PhoneRunRecord? get() = shownRecord()
    override val messageBoxAvailable: Boolean get() = messageBox()
    override val changeRefusal: String? get() = if (canChange()) null else PhoneWindowRun.outOfReach
    override fun canShow(card: String) = known().any { it.id == card }
    override fun page(delta: Int) {
        val ids = openCards
        if (ids.size < 2) return
        val at = ids.indexOf(frontCard).coerceAtLeast(0)
        stage().first { it.id == ids[(at + delta + ids.size) % ids.size] }.let(::send)
    }
    /** A card awaiting its author never shows, and a put-aside one cannot come back while the phone cannot change anything. */
    override fun show(card: String): PhoneRunGo {
        val target = known().firstOrNull { it.id == card } ?: return PhoneRunGo.None
        if (target.awaiting != null && target.sentBackAt == null) return PhoneRunGo.Refused(PhoneWindowRun.notOnHome)
        if (target.minimized && !canChange()) return PhoneRunGo.Refused(PhoneWindowRun.outOfReach)
        send(target)
        return PhoneRunGo.Went
    }
    /** The closed rows the board left out are read first and the key looked for again within the ask's time. */
    override suspend fun showTask(key: String): PhoneRunGo {
        if (board() == null) return PhoneRunGo.Refused(PhoneWindowRun.notRun)
        fun held() = board()?.tasks?.firstOrNull { it.key == key || it.id == key }
        if (held() == null && board()?.closedLeftOut != null) {
            readClosedRows()
            repeat(30) { if (held() == null && board()?.closedLeftOut != null) delay(100) }
            if (held() == null && board()?.closedLeftOut != null) return PhoneRunGo.Refused(PhoneWindowRun.notRun)
        }
        val found = held() ?: return PhoneRunGo.None
        openRecord(found.id)
        return PhoneRunGo.Went
    }
    override fun showTab(tab: String) { shownRecord()?.let { askTab(it.task, tab) } }
    override fun focusMessageBox() { home(); focusMessage() }
    override fun button(kind: PhoneRunButton.Kind): PhoneRunButton? {
        val front = frontCard ?: return null
        return known().firstOrNull { it.id == front }?.let { PhoneRunButtons.button(kind, it) }
    }
    override fun press(button: PhoneRunButton): String? = pressShown(button)
}

private const val SENT_HOLD_NANOS = 3_000_000_000L
