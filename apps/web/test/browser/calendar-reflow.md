# Calendar reflow browser regression

Run the web Vite server, open `/test/browser/calendar-reflow.html`, and set the browser viewport to either 320×568 or 360×643. From a fresh page, run `await window.checkCalendarReflow(1)` for 100% CSS zoom or `await window.checkCalendarReflow(2)` for 200%. The fixture uses fictional data. It checks the bounds of all 31 dates, the shift indicator, the details below the grid, and day sheets for dates with and without a shift. At 200%, it also checks that the next-shift card fits.

At each zoom level, run `await window.checkCalendarMonthPicker()` separately. This checks the month dialog's overflow, whether the apply action can be scrolled into view, and whether cancel restores focus within 2000 ms. A dialog failure does not stop the grid check. CSS zoom exercises browser layout. Device zoom and screen-reader behavior need separate tests.
