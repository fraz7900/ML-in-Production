| Run | Result | Log |
|---|---|---|
| F-T-056-845 test before the repair (commit `995296521`) | red for suspended and banned, green for signed out and active | `845-red.log` |
| The 300-strangers test 20 times, beside `files/store.test.ts` and `auth/sign-in-line.test.ts` | green (20 `RUN300` lines, 144 tests passed) | `twenty-beside.log` |
| 60 ms more per lookup | green | `slow60.log` |
| 135 ms more per lookup (not asked; the case of F-T-056-846) | green | `slow135.log` |
| Fault `noforget`: the new line of `secondLook` out | red for suspended and banned | `fault-noforget.log` |
| Fault `noline` | red: uploads never enter the line (1 entry, 301 expected) | `fault-noline.log` |
| Fault `foreground` | red: 97 connections taken against 1 | `fault-foreground.log` |
| Fault `refuses` | red: 292 full-line words for 291 refused uploads, the extra one is the chat request | `fault-refuses.log` |
| Shared build, typecheck | pass | `build-shared.log`, `typecheck.log` |
| Lint, `apps/mobile/data/**` ignored (old scratch of this worktree) | pass | `lint-without-scratch.log` |
| `src/files src/auth src/admission.test.ts` | 30 files, 680 tests passed | `tests.log` |

Added lines: 3 in the product (`auth/barred.ts`), 40 in the test, 1 README line changed.

Every `403 suspended` speaks of the person who asks: `auth/routes.ts`, `auth/barred.ts`, `files/store.ts`, `rooms/eligibility.ts`
(the requester), and `auth/replace.ts` (no sign-in, so `secondLook` leaves it). Under 409 the word `suspended` can mean the other
person (calls, talk), so the new line asks for 403.

Looked at, not changed: the events socket checks its session again outside any request (`delivery.ts`: the expiry timer, the
check after subscribing, the check before each send) and closes on a revocation. None of these tells the line to forget the
key. The next request with it is refused at its lookup, which does.
