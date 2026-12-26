# T-054 L3b: small things seen in the picture book

I looked at the book of L3 (`4d1a5fa8`): the look is there, calm and clear. Six small things, as `agent/T-054-l3b-polish` from `4d1a5fa8`; rules as in `l3-brief.md`.

1. **A chip never leaves the screen.** "Happy to help with English if you help with yours" and the chosen "Want to chat about culture and everyday life?" run over the right edge at 390 wide. A long chip wraps inside itself (at most the width of its row, corners 24 then); test at 360 wide and at twice the letter size, for every ready-made sentence with the longest language and interest of the server's list. If the test tool knows no widths, hold the style (`maxWidth: "100%"`, the text may shrink and wrap) and show it in the book at 360.
2. **Names inside a sentence are small:** "You both like music", "We share an interest in old film songs", "Would love your music recommendations"; languages keep their capital. On a chip of its own: "Music".
3. **Two common lines become one** where both exist: "You both like music and speak English". Several: at most two interests and one language, then no more.
4. **The profile:** what a person came for is far down below nine sentences. Order: circle, name, common line, chips, bio; then "Send friend request" with the chosen hello shown above it ("Hi! I'd like to connect", changeable with "Choose other words", which opens the list), then "Ask a question", plain. Sending with one tap uses the first hello. What is sent, and the guards, stay; the older tests that choose a hello first go through "Choose other words".
5. **The chat:** the note about call settings stands above every chat; make it one small grey line, "Voice calls are coming soon." (allowed change of words), and leave the first half out. "Report" and "Block" begin at the left edge of the other text.
6. **Requests:** "From quiet_owl" becomes the name alone beside the circle, because "Received" stands above it already; a screen reader still hears "From quiet_owl".

The profile setup ("en", "music") is changed by another builder (T-055 b5, `ProfileSetupScreen.tsx`): leave that file.
At most 250 lines with tests; past 350 stop. The full app run once at the end, the book anew. Text `data/pr-t054-l3b-body.md`. If something is unclear, at most 6 lines with your recommendation first; else begin.
