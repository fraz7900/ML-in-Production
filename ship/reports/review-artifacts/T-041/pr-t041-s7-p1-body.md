T-041 S7 P1: the app learns the words and requests of practice calls

## What this brings for users
Nothing yet. No screen, no timer, no call. The new code is not used by any screen, and `PRACTICE_SCREENS_ENABLED` is `false`.

## What changes
- The first commit is the ordinary merge of `39b974ee` (contract S6-0).
- `api/errors.ts` takes the five refusal words from the contract (`TalkRefusalCode`). The error body stays strict.
- `viewmodel/errorText.ts` has a neutral text for each word, with no name in it.
- New `practice/practiceApi.ts`: create, list, one, decline, cancel and own state. A request with no answer is broken off after 10 s. `practiceFailure` judges a failure by the status first and the word second. Unknown fields are dropped (D-260).
- A reply about another request than the one asked for is refused: `one`, decline and cancel compare the id; `create` compares the person, language and sentence.
- A success reply the app cannot use is judged `unreadable`, apart from a 400: the request may exist, so the screens' logic must read the list and neither send a new key nor say that it failed.
- The accept is not here. Its reply is a call (`TalkCallView`) and needs the `Call-View: 2` header, so it belongs to P2a.
- `newRequestKey()` next to `generateInstallId`: a v4 UUID from the native source, or none.
- `calls/rollout.ts`: `PRACTICE_SCREENS_ENABLED = false`.
- `api/endpoints.ts`: the four paths and the list shape.

## Tests
New `__tests__/practiceApi.test.ts`. `__tests__/unknownFields.test.ts` now covers the practice adapter too: its replies are in the tables, its paths are counted, and it is the second file allowed to pass its own reply schema to the client.

Deliberate faults, each turned a test red: one word left out; `strictObject` loosened; a word without its own text; unknown field kept; body not checked before sending; only 201 accepted; cancel sent as decline; word judged before status; unknown 409 word not a conflict; limit of 30 s; no abort at the limit; timer left running; fixed key; fallback key when the source fails; switch on; id, recipient, language or sentence of a reply not compared; unreadable reply judged a plain failure.

## Results
- All app tests: 165 of 165 suites, 2303 passed, 10 todo. An earlier full run had one failure in `phoneCallTest` (a child process still present after an abort); it passed alone and in the later full runs.
- Typecheck, lint and `scripts/check.sh` pass. No backend suite was run.

## Limits
- Nothing was tried against a real server or a phone.
🤖 Generated with [Claude Code](https://claude.com/claude-code)
