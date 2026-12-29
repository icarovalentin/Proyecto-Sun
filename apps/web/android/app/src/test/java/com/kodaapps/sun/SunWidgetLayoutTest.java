package com.kodaapps.sun;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** Where the big widget puts "hasta 07:00", by the size the launcher reports. */
public class SunWidgetLayoutTest {
    @Test
    public void narrowAndTallUsesItsOwnLine() {
        // Galaxy S21, 4 × 2 cells.
        assertTrue(SunWidgetRenderer.untilOnOwnLine(300, 192));
    }

    @Test
    public void wideOrShortKeepsItBesideTheInstitution() {
        assertFalse(SunWidgetRenderer.untilOnOwnLine(400, 192));
        assertFalse(SunWidgetRenderer.untilOnOwnLine(300, 150));
    }

    @Test
    public void unknownSizeKeepsItBesideTheInstitution() {
        assertFalse(SunWidgetRenderer.untilOnOwnLine(0, 0));
    }
}
