## T-041 S7 P11: the time of a practice call

On P8b. Only practice calls, which stay switched off: nothing changes for users, and nothing changes for friends' calls.

**What it says**
- Once in the room: "This call ends by itself after {n} minutes.", n from the server's two times.
- Two minutes before the end: "About two minutes left.", once.
- At the end: "The time for this call is over." if the server's reason is `ended` and the length is nearly used up; else "The call ended.".

**How the time is counted:** from when the app first saw the call (`joinPractice`), against the call's length. The phone's clock is never compared with the server's. A call joined late counts too long.

**What "nearly" is:** the last 60 seconds. Both have to join within 30 s of the yes (D-302), so the app counts up to about half a minute short, and the end takes a moment to arrive. 60 s is twice that. The price: if the other person hangs up in the last minute, it also says the time is over.

**Screen:** a practice call's screen scrolls; "End call" and "Close" lie outside the scrolling part. A friend's call's screen is drawn as before. Each sentence is said once (Android: live region; iOS: `useSpoken`).

**Tests and faults:** `t041-s7-p11.test.ts`; 14 deliberate faults, each turns a test red. No existing test changed.

**Limits:** nothing tried on a phone. A phone that halts the app's timers in the background says "two minutes" late. If the phone's clock is set by hand during a call, the last sentence can be the wrong one of the two.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
