T-041 S7 P3f: the asker's machine, the open points of review round 2

On top of P3e (`e05d02ac`). First commit: the reproductions as failing tests (7 red; the 5 cases for 2255 pass already, the code was right). No screen is mounted; `PRACTICE_SCREENS_ENABLED` stays `false`.

## Fixed

| Finding | What the machine does now |
|---|---|
| 2251 | A request found in a list is taken only if a POST of this key got no clear answer (none, 5xx, unreadable). While every POST was clearly refused (409, 429, 4xx), `before` is taken anew at each POST and nothing from a list is adopted, at "Try again", "Close" or "Cancel". |
| 2252 | A 409 `conflict` within 10 s after `joinOver`: the same POST once more after 2 s, before any text. |
| 2253 | `readOne` and `readList` carry a number (`asked`) and the answer carries it back; only the last one counts. "Cancel" takes a new number, so it now asks its own list where it used to wait for one already under way. |
| `silent` | `joinOver` carries `silent`: no text. |
| 2254 | The list for P4 in the head of `askMachine.ts`, now eleven points. |
| 2255 | Each of the six faults turns a test red, or has no counterpart (below). |

The pause before repeating a refused join (decision 2297): this machine sends each `join` once and hears no refusal, so it is P4's (point 5 of the list).

## What stays possible (2251)

A 503 can come after the COMMIT, and the app cannot tell it from any other (every status of 500 or more is one failure). So a 503 counts as "no clear answer". With the asker's other phone making the same three choices:

- after two 503 ("We couldn't send your request"), if this phone then hears of the other phone's request: "Close" can cancel it or end its call, "Try again" can join it;
- as before, after a POST whose answer was lost (accepted limit, plan 10.3).

After a 429, 409 or 4xx only, it is no longer possible. Two of the reviewer's four probes G (the 503 ones) therefore stay red, on purpose.

## Also not changed

- The reviewer's probe I: a new tap right after `joinOver` still goes out; the 409 is what is repeated (the brief's way).
- The fault "online remembered although nothing hangs": the check was dead code, since every request clears the mark. It is removed.

## Existing tests changed, because the shape or the rule changed

Read effects now carry `asked` (assertions use any number; one asserts 2); one `joinOver` gets `silent: false` in two files; after a 429, "Close" now counts two list reads (2253). The harness answers the last question unless a test names another.

## Checks

Full app run at this head: 172 of 172 suites, 2425 passed, 10 todo. Typecheck, lint and `scripts/check.sh` pass. 17 deliberate faults, those of 2255 among them, each turn a test red. The simulation holds over 20,000 seeds. No backend suite; the reviewer probes were not run as files, their cases are in `askRound2.test.ts`. 275 changed lines.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
