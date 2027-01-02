package com.getinfinitary.kit

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The fork's rule, the captain: a feature they ask for is gated behind a setting that is on in every instance. Open card
 * pictures on the canvas starts on and keeps each choice on this phone.
 */
class PhoneCardCanvasTest {
    private class Memory : PhoneSaved {
        val held = mutableMapOf<String, String>()
        override fun read(key: String): String? = held[key]
        override fun write(key: String, value: String?) { if (value == null) held.remove(key) else held[key] = value }
    }

    @Test fun switchStartsOnAndKeepsEachChoiceAcrossReads() {
        val memory = Memory()
        assertTrue(PhoneCardCanvas.saved(memory))
        for (on in listOf(false, true, false)) {
            PhoneCardCanvas.save(on, memory)
            assertEquals(on, PhoneCardCanvas.saved(memory))
        }
    }
}
