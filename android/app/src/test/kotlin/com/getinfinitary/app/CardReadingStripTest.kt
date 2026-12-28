package com.getinfinitary.app

import android.app.Application
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.width
import androidx.test.core.app.ApplicationProvider
import com.getinfinitary.kit.CardReading
import com.getinfinitary.kit.PhoneWords
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The reading strip's speed keeps its whole rate on a narrow card (docs/android.md, "Reading a card aloud"). The bug: on
 * the 320dp emulator the Android check runs on, the strip's four 48dp controls and their gaps left the speed too little
 * room, and 1.25 times read "1.25" with its × cut off. Data: the strip as a card draws it, paused at 1.25 times, in the
 * 288dp a 320dp phone's card leaves it between its 16dp margins.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w320dp-h640dp-mdpi")
class CardReadingStripTest {
    @get:Rule val compose = createComposeRule()
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Before fun words() { PhoneWords.source = ResourceWords(context.resources, context.packageName) }

    @Test fun theSpeedKeepsItsWholeRateOnANarrowCard() {
        var rateWidth = 0
        compose.setContent {
            PhoneLook(dark = false) {
                rateWidth = rememberTextMeasurer().measure("1.25\u00D7", PhoneFonts.mono).size.width
                Box(Modifier.width(NARROW_CARD).testTag("narrow-card")) {
                    CardReadingStrip(CardReading.Phase.Paused, 3, 9, 1.25, {}, {}, {}, {}, {})
                }
            }
        }
        val speed = compose.onNodeWithTag("card-reading-speed").getBoundsInRoot()
        val card = compose.onNodeWithTag("narrow-card").getBoundsInRoot()
        val density = compose.density.density
        assertTrue("The speed is ${speed.width} wide, narrower than its rate's ${rateWidth / density}dp", speed.width.value * density >= rateWidth)
        assertTrue("The speed keeps its 48dp target, not ${speed.width}", speed.width >= 48.dp)
        assertTrue("The speed ends inside the card: ${speed.right} past ${card.right}", speed.right <= card.right)
    }

    private companion object {
        val NARROW_CARD: Dp = 288.dp
    }
}
