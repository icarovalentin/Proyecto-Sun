# Calendar reflow browser regression

Run the web Vite server, open `/test/browser/calendar-reflow.html`, set the browser viewport to 320×568, then run `await window.checkCalendarReflow()` in the browser console. The fixture creates isolated fictional data. It applies CSS zoom 200%, checks the painted bounds of every two-digit date, checks horizontal overflow in the next-shift card, day sheets and month dialog, and checks dialog action visibility and focus return. It uses browser layout and is not a substitute for real-device, browser zoom, or screen-reader testing.

After cancel, the regression checks actual focus until it returns or 2000 ms elapse, reports the elapsed time, and fails on timeout; it does not treat dialog closure alone as success.
