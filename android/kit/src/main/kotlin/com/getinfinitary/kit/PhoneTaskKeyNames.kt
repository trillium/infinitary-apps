package com.getinfinitary.kit

/**
 * Write task keys with project names on the phone (docs/task-keys.md, "On the phone"; the iPhone's `PhoneTaskKeyNames`):
 * this phone's own switch under Settings, Appearance, on until a person turns it off and never sent to the computer. A
 * drawn key swaps the short code for the project's name part, `harbour-survey-14` for `HARB-14`, by the computer's own
 * rules (`src/shared/taskKeys.ts`); the stored key stays what every press, link and test tag names.
 */
object PhoneTaskKeyNames {
    const val KEY = "phone-task-key-names"

    fun saved(saved: PhoneSaved): Boolean = saved.read(KEY) != "false"

    fun save(on: Boolean, saved: PhoneSaved) = saved.write(KEY, if (on) "true" else "false")

    /** The name of the project `key` belongs to, by its short code; null for a key of no listed project or a blank name. */
    fun projectName(key: String, projects: List<PhoneBoard.Project>): String? {
        val code = key.substringBefore('-', missingDelimiterValue = "")
        return projects.firstOrNull { it.key == code }?.name?.trim()?.takeIf { it.isNotEmpty() }
    }

    /** Each project's name part by its short code, for the board's projects; a project without a key draws nothing. */
    fun parts(projects: List<PhoneBoard.Project>): Map<String, String> =
        partsOf(projects.mapNotNull { project -> project.key?.let { it to project.name } })

    /**
     * The computer's `projectNameParts`: a project keeps its short code, and is absent here, when its name part is
     * empty, is another project's name part, or equals another project's short code in any case, since a part that
     * could mean two projects would name the wrong task.
     */
    fun partsOf(projects: List<Pair<String, String>>): Map<String, String> {
        val wanted = projects.map { (key, name) -> key to part(name) }
        val byPart = mutableMapOf<String, MutableSet<String>>()
        val byKey = mutableMapOf<String, MutableSet<String>>()
        for ((key, part) in wanted) {
            byPart.getOrPut(part.lowercase()) { mutableSetOf() } += key
            byKey.getOrPut(key.lowercase()) { mutableSetOf() } += key
        }
        val parts = mutableMapOf<String, String>()
        for ((key, part) in wanted) {
            if (part.isEmpty()) continue
            val folded = part.lowercase()
            val others = (byPart[folded].orEmpty() + byKey[folded].orEmpty()) - key
            if (others.isEmpty()) parts[key] = part
        }
        return parts
    }

    private val wholeKey = Regex("^([A-Z0-9]{2,4})-([0-9]{1,9})$")

    /**
     * `key` as the computer's window draws it (`displayTaskKey`): its short code swapped for the project's name part
     * when it has one, and the key as stored otherwise or for anything that is not one whole key.
     */
    fun drawn(key: String, parts: Map<String, String>): String {
        val match = wholeKey.matchEntire(key) ?: return key
        val part = parts[match.groupValues[1]] ?: return key
        return "$part-${match.groupValues[2]}"
    }

    /** `TASK_KEY_IN_TEXT` (`src/shared/taskKeys.ts`); its classes are ASCII, so both regular expressions read the same UTF-16 text alike. */
    private val keyInText = Regex("(?<![A-Za-z0-9_-])[A-Z0-9]{2,4}-[0-9]{1,9}(?![A-Za-z0-9_-])")

    /**
     * The computer's `drawTaskKeysIn`: each whole key in `text`, found by its `TASK_KEY_IN_TEXT`, drawn as [drawn] draws
     * it, for words written around keys, such as the record's Waiting on banner.
     */
    fun drawnIn(text: String, parts: Map<String, String>): String =
        if (parts.isEmpty()) text else keyInText.replace(text) { drawn(it.value, parts) }

    /**
     * The computer's `nameToPart`: trimmed, each run of spaces one hyphen, in lowercase. JavaScript's `\s` is Unicode
     * whitespace, which Android's regular expressions cannot ask for, so its characters are named here; Java's
     * `lowercase` applies the same final sigma JavaScript's `toLowerCase` does.
     */
    fun part(name: String): String {
        val words = mutableListOf<String>()
        val word = StringBuilder()
        for (char in name) {
            if (char !in SPACES) word.append(char)
            else if (word.isNotEmpty()) { words += word.toString(); word.clear() }
        }
        if (word.isNotEmpty()) words += word.toString()
        return words.joinToString("-").lowercase()
    }

    private val SPACES: Set<Char> = setOf(
        '\u0009', '\u000A', '\u000B', '\u000C', '\u000D', '\u0020', '\u00A0', '\u1680', '\u2028', '\u2029', '\u202F',
        '\u205F', '\u3000', '\uFEFF',
    ) + ('\u2000'..'\u200A')
}
