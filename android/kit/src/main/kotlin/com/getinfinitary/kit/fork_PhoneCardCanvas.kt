package com.getinfinitary.kit

/**
 * Open card pictures on the canvas, this phone's own switch under Settings → Appearance: on until a person turns it off
 * (the fork's rule, the captain: a feature they ask for ships behind a setting that is on in every instance), kept in the
 * app's preferences and never sent to the computer. Off, a tap on a picture in a card opens the picture alone.
 */
object PhoneCardCanvas {
    const val KEY = "phone-card-canvas"

    fun saved(saved: PhoneSaved): Boolean = saved.read(KEY) != "off"

    fun save(on: Boolean, saved: PhoneSaved) = saved.write(KEY, if (on) null else "off")
}
