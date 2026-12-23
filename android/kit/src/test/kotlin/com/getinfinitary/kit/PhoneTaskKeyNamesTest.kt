package com.getinfinitary.kit

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The captain's ask to tell a card's project from its header with some 200 projects, as the iPhone kit's
 * `PhoneTaskKeyNamesTests`: Android draws each task key with its project's name exactly as the computer's window does.
 * Each reading is a board and the computer's own name parts, drawn keys and keys drawn inside words for it
 * (`projectNameParts`, `displayTaskKey`, `drawTaskKeysIn`, written by scripts/generate-phone-scene.ts).
 */
class PhoneTaskKeyNamesTest {
    private val readings = iosFixture("PhoneTaskKeyNames.generated.json").list

    private fun projects(reading: JsonElement) = reading["projects"].list.map(PhoneBoard.Project::read)

    @Test fun namesEachProjectAsTheComputerDoes() {
        assertEquals(3, readings.size)
        for (reading in readings) {
            val expected = (reading["parts"] as JsonObject).mapValues { it.value.text!! }
            assertEquals(projects(reading).map { it.name }.toString(), expected, PhoneTaskKeyNames.parts(projects(reading)))
        }
    }

    @Test fun drawsEachKeyAsTheComputerDoes() {
        for (reading in readings) {
            val parts = PhoneTaskKeyNames.parts(projects(reading))
            for (key in reading["drawn"].list) {
                assertEquals(key["key"].text, key["drawn"].text, PhoneTaskKeyNames.drawn(key["key"].text!!, parts))
            }
        }
    }

    /** The record's Waiting on banner names each task as its Waits on line does, as the computer's record does. */
    @Test fun drawsKeysInWordsAsTheComputerDoes() {
        for (reading in readings) {
            val parts = PhoneTaskKeyNames.parts(projects(reading))
            for (text in reading["drawnIn"].list) {
                assertEquals(text["text"].text, text["drawn"].text, PhoneTaskKeyNames.drawnIn(text["text"].text!!, parts))
            }
        }
    }

    /**
     * The captain's choice for a long project name the card bar cuts, as the iPhone kit's: the card's head names the
     * key's project in full, its name with the ends trimmed, and names nothing for a key of no project or a blank name.
     */
    @Test fun namesAKeysProjectInFull() {
        val first = projects(readings[0])
        assertEquals("firstmate-share", PhoneTaskKeyNames.projectName("FIS-14", first))
        assertEquals("Tide   tables", PhoneTaskKeyNames.projectName("TIDE-120", first))
        assertNull(PhoneTaskKeyNames.projectName("ZZZ-3", first))
        assertNull(PhoneTaskKeyNames.projectName("FIS", first))
        val second = projects(readings[1])
        assertEquals("tide CLOCK", PhoneTaskKeyNames.projectName("TID2-9", second))
        assertNull(PhoneTaskKeyNames.projectName("BUOY-1", second))
        assertNull(PhoneTaskKeyNames.projectName("MOOR-5", second))
        assertEquals("Night\twatch", PhoneTaskKeyNames.projectName("WTCH-2", projects(readings[2])))
    }

    /** The fork's rule for an asked feature: on until a person turns it off, as the computer's own switch ships. */
    @Test fun isOnUntilTurnedOff() {
        val kept = mutableMapOf<String, String>()
        val saved = object : PhoneSaved {
            override fun read(key: String) = kept[key]
            override fun write(key: String, value: String?) { if (value == null) kept.remove(key) else kept[key] = value }
        }
        assertTrue(PhoneTaskKeyNames.saved(saved))
        PhoneTaskKeyNames.save(false, saved)
        assertFalse(PhoneTaskKeyNames.saved(saved))
        PhoneTaskKeyNames.save(true, saved)
        assertTrue(PhoneTaskKeyNames.saved(saved))
    }
}
