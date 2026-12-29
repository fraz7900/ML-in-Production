T-056: the app reads names a few at a time

The Requests tab read one profile per person, all at once (up to 200). The server will soon let only a few requests of one sign-in wait at once (D-614, D-616), so some reads would be refused and show "Someone" for a minute.

- One book now has at most 4 profile reads on their way; the other ids wait in order.
- A read sent 60 s ago or longer (wall or elapsed clock) no longer holds a place, so unanswered reads cannot block the book; a clock set back frees none, and a place once given up is not taken back. No timer.
- Closing the book drops what waits.

Tests: typecheck and lint pass, all mobile tests pass (4281, 10 todo). Seventeen planted faults each turn a test red. No package, contract or server change.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
