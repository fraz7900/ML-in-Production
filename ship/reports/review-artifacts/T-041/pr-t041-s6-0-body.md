feat(yaarian): T-041 S6-0 the contract for asking somebody for a practice call

Branch `agent/T-041-s6-0-contract`, on top of S5c3f (`f96cd1d4`). Contract only: `packages/shared/**`, its tests, one app test, and one line in `ship/critical_paths.txt`. About 120 changed lines. No route, no screen, no migration, no dependency. Practice calls stay switched off.

## What this brings for users
Nothing yet. It fixes the words in which the app and the server will talk about a request to practise together, before either is built.

## What changes
- **Five fixed refusal words** (`TalkRefusalCode`): `not_available`, `email_not_confirmed`, `practice_off`, `day_limit`, `person_limit`. `not_available` is about the other person and never says why; the others are about the person who acts.
- **`PracticeOwnState`** for `GET /v1/me/practice`: `ready`, `practice_off` or `email_not_confirmed`, about me alone.
- **Two events**, `talk.request.received` and `talk.request.updated`, in all three protocol versions, with the rule who gets them: never the recipient of a request that was not shown to them.
- **One new fact**, `otherReachable`, at the request and at the accept stage, with the server-only reason `not_reachable`. Strict facts make every caller supply it.
- **Comments that are part of the contract:** how long a create's key is good (at least 24 hours; the app throws it away after 60 seconds); that a request which the other person cannot or does not want to get is stored and runs out instead of being refused; one countdown for each request, never against the phone's clock; which wait may still come after the facts were read.
- `ship/critical_paths.txt` and the same list in `PROJECT.md`: `services/backend/src/talk/**`, the folder of the coming routes. Because of these two files a person has to merge this pull request.

## Who has to follow
- Server (S6a0): `http.ts` and `logging.ts` take the five words from here.
- App (screens slice, before the switch): `api/errors.ts` takes them too; until then it reads them as `internal`. Today's app parses the two new events and does nothing with them. An app older than this contract drops an event type that it does not know and reads its lists again as after every connect.

## Design and decisions
`t041-s6-design.md` revision 5 (D-464, D-467), checked before this was written; D-407, D-409, D-430, D-449, D-470.

## Tests
- `talk.test.ts`: each stage refuses for the new fact with its own reason, and in the order of the list when several things are wrong; exactly five words, and none of the server's own reasons is among them; the three states and nothing else.
- `contracts.test.ts`: both events parse in both versions; the list of event types matches the schema.
- App `unknownFields.test.ts`: both events with unknown extra keys.

## Dependency report
None.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
