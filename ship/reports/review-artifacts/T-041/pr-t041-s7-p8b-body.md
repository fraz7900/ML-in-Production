## T-041 S7 P8b: asking from a profile joined to the practice layer

On P7b, with the ordinary merge of P8 (`afc2f279`). `PRACTICE_SCREENS_ENABLED` stays `false`: nothing changes for users.

**What it does:** `SignedInApp` gives the session's practice object to the discovery screen (and so to a profile) and my own state to Settings.

**Tests:** `t041-s7-p8b.test.ts` goes through the app's own wiring: Find friends, a found person, the profile's part, a sentence, "Ask", then "Sending your request…" on the practice screen; Settings has my state; with the switch off there is no part, no screen and no request. One fault for each of the two props, both red.

**Results:** typecheck, lint and the related tests pass. The full app run is at P11's head.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
