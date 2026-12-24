T-041 S7 P4c: the asker's runtime is wired into the app (switched off)

Last step of P4. `PRACTICE_SCREENS_ENABLED` stays `false`, so nothing changes for users.

**What it does**
- Merges P2d (`c5b50ff5`): a practice join can be taken back.
- `practiceRuntimeFor` (new, `src/practice/practiceScope.ts`): one runtime per session, put together from the server, the joiner and the call controller. `takeBack` is the real `takeBackPractice(callId)`.
- With the switch off it returns null before anything is made: no runtime, request, timer or listener. The same without calls, and after the session.
- `SignedInApp`: tells the runtime when the socket opens and when the app returns to the front; the foreground listener exists only when there is a runtime.

**Held by tests**
- Ask to connected through the real scope, request builders, joiner, runtime and controller (stand-in server and room).
- A friend's ring, before or after the runtime is made, is heard: no call is read under it.
- "Cancel" while connecting: one "End", no ended screen.
- F-T-041-2252: a join fails by itself, its "End" is still out, the next tap meets a 409 and is sent once more after 2 s.

**Checks**
- Full app run: 179 suites, 2592 passed, 10 todo.
- Lint, typecheck, `check.sh`: pass.
- 8 deliberate faults, each turned a P4c test red: switch ignored, no take-back, call slot not subscribed, first slot not told, no retry after `joinOver`, socket open not told, foreground not told, listener not removed.
- No backend run (no backend change). No run on a phone.

**Not covered**
- Sign-out is tested on the runtime (P4a2), not again through this factory.
- No screen reads the runtime yet, so `SignedInApp` only feeds it.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
