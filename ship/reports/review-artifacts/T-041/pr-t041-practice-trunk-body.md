T-041 S7: the practice trunk (the asker's side, the screens, the Settings switch and the server part joined)

From `ba3b82bb` (P4e), ordinary merges: `6edba0a5` (P10b), `45b495f5` (P8c, with the server part `10c9219c`), `494108ec` (P7c). `PRACTICE_SCREENS_ENABLED` stays `false`.

**Conflicts, and what each side promised**
- `PracticeLayer.tsx`, Android back (P4d and P10b): at an ending it is "Close" and cancels no call that a late yes began (P4d), and with the report panel open it closes the panel only (P10b). Under a call it is not ours, as both had it. P7c's speech (merged without conflict here) is kept.
- `practiceScope.test.ts`, twice: the tests of both sides are all kept; the stand-in server has both sides' extras (a read that hangs; a list and my switch).
- `PracticePart.tsx`: the Settings switch (P8c) and the spoken failed tap with named choice groups (P7c): imports only.

**Where two slices meet**
- A tap on "Ask" that is not taken now returns false (P4d, F-T-041-2346), and P7c says so to the person.

**Added tests (`practiceTrunk.test.ts`)**
- `SignedInApp` gives Settings the session's practice state.
- Back with the report panel over an asker's ending closes the panel only.
- The doors the screens use are there.
- 2417 through the real factory: asking a person whose request I put away draws their card again.
- My request accepted while their call is connecting waits 10 s and is ended; theirs goes on.

**Checks**
- App: 210 suites, 3062 passed, 10 todo. Shared package: 377 passed. Typecheck, lint, `check.sh`: pass.
- In one earlier full run the `phoneCallTest` case that runs a script under `tsx --test` failed; it passes alone and in the final run. These merges do not touch it.
- No backend suite run here, no phone run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
