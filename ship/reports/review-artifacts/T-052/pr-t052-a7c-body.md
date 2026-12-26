## T-052 A7c: the app's two last lines joined, and the small points of the reviews

App only. Branch `agent/T-052-a7c-app-join`, from `b8a857b1`.

### The joining (`c9a2b124`)
Merges A7b1 (the open chat, `70df9162`). One conflict, the import lines of `SignedInApp.tsx`; each import now has its own line (F-T-051-297). The merge commit holds only the joining.

### Points
| Point | What holds now | Test (`__tests__/`) |
|---|---|---|
| F-T-048-477 | A registration given up after 10 s is broken off; a late 201 is dropped and its sign-in ended (`DELETE /v1/session`, no new route) | `a7cFixes` |
| F-T-048-471 | A lost status question is asked again at the next return and after further socket failures. A7d replaces this by one rule | `a7cFixes` |
| F-T-048-476 | A damaged sign-in, or a later build's mark that names nobody this build reads, fails the load instead of erasing | `a7cFixes` |
| F-T-048-466 | While a sign-out drains no read leaves; hang-ups and reports still do | `a7cFixes` |
| F-T-048-478 | "If others could see your profile, friends still can, and others may find it for up to a year." | `a7cFixes` and three older tests |
| F-T-051-296 | The list of everything that speaks through the two hooks now includes `PracticeLayer` | `a7Fixes` |
| From A7b1 | A message's 404 closes the chat; a second page of search results is read again; the name leaves the card's report panel | `openChatGone` |
| From A7b2 | A touch that was dragged away leaves nothing behind (all four guarded buttons) | `a7cFixes`, `suspendedScreen` |

### Older tests changed
`signOutQuestion`, `pr200-astra-r1` and `registerAnswers` quoted the old sentence of 478.

### Checks
Full app run: 238 suites, 3658 passed, 10 todo (before the last one-line assertion in `suspendedScreen`, which passed in the fault run). Typecheck, lint, `bash scripts/check.sh`: 0. 19 deliberate faults, each loaded and each red; control green.

### Not certain
- Nothing was tried on a phone. A finger dragged out and back in restarts the touch's time.
- 477: if the app is closed before the late 201, the next registration replaces that account, as before.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
