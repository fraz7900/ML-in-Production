# Yaarian project map

This map shows what your task is part of (D-283). It decides nothing: `PROJECT.md` and the decision log win over it, and
later decisions win over earlier ones. How sources are named:
- `D-NNN`: the decision log, `git show origin/ship-ledger:ship/decisions.md`.
- **Rules**: `PROJECT.md`, section "yaarian". **TB1** to **TB7**: `docs/threat-model.md`, "Trust boundaries".
- **Plan**: `plan-v2/execution-plan.md`, outside this repo. A plan is not a decision.
- **not decided**: no logged decision exists.

## 1. What Yaarian is

- An app where people practise speaking a language with each other and become friends (D-247). Speaking happens in
  one-to-one voice calls that both people accept (Rules).
- Later it also has clubs. A club is for exchanging ideas on a topic, not for language exchange (D-248).
- It is **not** a random or anonymous call app. The server never picks a partner. A person chooses a specific person, and
  that person must accept before anything starts (D-250, TB6).
- Accounts are for adults and use a chosen handle, not a real name (Rules).

## 2. Launch languages

English, Hindi, Urdu, Punjabi, Spanish, Arabic and Chinese (D-247).
- The code does not match yet: `services/backend/src/catalog.ts` has no Chinese, and has French and Bengali as extras.
- Not decided: whether Chinese means Mandarin, the Arabic dialect, the Punjabi script (Plan 8, question 15).
- Not decided: separate "I speak" and "I am learning" lists with levels (Plan 1.1). Today a profile has one flat list.

## 3. Modules and what depends on what

Paths are under `projects/yaarian/`. A change in a row can break every row that depends on it.
**Contract: `packages/shared`.** Zod contracts and pure rule functions. Depends only on `zod`; the backend and the app both
depend on it. Easiest to break: the interface lock. Only the orchestrator changes it (Rules, "Interface lock").

**Backend: `services/backend/src`.** Every part also uses `packages/shared`, `db.ts` (Postgres) and `http.ts` (errors).
All parts except `rooms` read the signed-in account through `auth`; `rooms` does so through `calls`. All parts use the rate
limits in `limits.ts`; `chat.ts`, `consent/v3.ts` and `delivery.ts` share the time budgets in `budget.ts`.

| Part | What it does | Also depends on | Easiest to break |
|---|---|---|---|
| `auth/` | Accounts, sessions, invitation codes, deleting one's own account, who is asking | `catalog`, `limits`, `admission`; `safety/erase/ended`; closing an account: `calls`, `friends`, `talk`, `delivery` | No token or code in a URL or log (TB1). No account row lock (`tasks/T-033.md`, "Rules") |
| `profiles.ts` | Own profile, discovery, reading a profile | `catalog`; reads the blocks table | Filtered browsing only, never a suggested partner (TB6) |
| `friends.ts` | Friend requests and friendships; pair locks used by others | `catalog`, `delivery` | Fixed prompt, no free text (Rules, "Product rules") |
| `chat.ts` | Messages between friends | `friends`, `consent`, `delivery` | No message before a request is accepted (TB2) |
| `consent/` | Private call switch for each friend, warm-up | `friends`, `delivery` | Switching off is silent: a friend sees only their own switch and whether both are on, and must not learn more from timing (Rules, D-143, D-200). It refuses new tokens and joins but does not end a live call (D-147) |
| `calls/` | Ring, accept, end | `consent`, `friends`, `rooms/media`, `talk`, `safety/erase/ended`, `delivery` | Only the session that accepted gets the callee's token (D-112) |
| `rooms/` | LiveKit rooms, tokens, join checks, clean-up | `calls`, `consent`, `friends`, `safety/erase/ended`, `delivery`, LiveKit | Token expiry does not end audio, so every join is checked (D-004). Uncertain clean-up is never settled by a timer (D-001) |
| `talk/` | Practice calls: ask, accept, end | `calls`, `rooms`, `delivery` | One acceptance is good for exactly one call (TB6). Off by its switch |
| `safety/` | Block, report, remove a friend (`unfriend.ts`); `safety/erase/` erases what a deleted account leaves | `auth`, `calls`, `friends`, `talk`, `delivery`; reads messages, deletes consent rows | A block ends the call and stops new requests (TB4). Removing a friend also ends the call, but the two may ask each other again. Kept reports are never erased early (Rules, "No call audio is recorded") |
| `staff/` | The staff command in a terminal: read reports, decide, bar, make invitation codes | `auth`, `friends`, `safety`, `talk`, `delivery` | Every look and decision leaves one line in the staff log. A screen says only what is true now |
| `files/` | A store for files, used by nothing yet | `auth`, `admission`, `limits` | Off: the server does not start with `FILES=on` |
| `delivery.ts` | WebSocket events, push queue | `auth`, `consent/warmup`, `admission`, `limits` | Events are hints and can be lost; the app must re-read over REST (Rules, "M1 delivery model"). No push sender is connected |

`calls` and `rooms` import each other, and both use `consent`: a change to who may call can affect all three. Redis is used
only for rate limits. Table changes go in `services/backend/migrations/`.

**App: `apps/mobile/src`.** Talks to the backend only through `api/` and `events/`.

| Part | What it does | Also depends on | Easiest to break |
|---|---|---|---|
| `api/`, `events/` | REST client; live events | `packages/shared`, `serverData.ts` | Unknown reply fields are dropped, never stored, shown or logged. The server stays strict (D-260) |
| `session/`, `sync/` | Stored sign-in; data tied to one session | `sync` on `session`, `api`, `events`; `session` on `viewmodel` | Work left over from an old sign-in must never reach a new account (`SignedInApp.tsx`) |
| `viewmodel/`, `hooks/` | Screen logic without layout | `api`, `events`, `sync`, `calls` | No private detail in error text (TB5) |
| `screens/`, `ui/` | What people see | `viewmodel`, `hooks`, `api`, `events`, `sync`, `session`, `calls` | The consent switch and Call button stay hidden (D-143, D-265) |
| `calls/` | Call control, microphone, LiveKit | `api`, `events`, `sync`, `config`, `viewmodel/consent`, LiveKit | `NATIVE_CAPTURE_ENABLED`, `CALL_ACCEPT_ENABLED`, `CALL_START_ENABLED` and `PRACTICE_SCREENS_ENABLED` stay `false` (`tasks/T-039.md`, "Rules for every slice") |

**Infra: `infra/`.** Docker files for local Postgres, Redis and LiveKit. The backend and the end-to-end scripts in `scripts/`
depend on it. Easiest to break: everything stays on 127.0.0.1 (Rules).
`infra/server/` is the set for one test server: Postgres, Redis, the backend and the front door, one command to deploy, go back
and see what runs (`yaarian.sh`), an alarm job (`look.sh`) and the running guide (`RUNBOOK.md`). Easiest to break: only the front
door answers from outside, and the database never goes back. Before an older version is started, read "A new version, and back"
in the guide: `yaarian.sh` knows the migrations, but not that a version older than the one that ran `ERASING=all` is forbidden.

**Ship tooling (repo root).** `shipctl`, `ship/`, `scripts/`: tasks, reviews, checks. All work depends on it. Easiest to break:
workers report through `shipctl report` and never edit `ship/status.json`; only the orchestrator writes the decision log;
nobody pushes to `main` (`PROJECT.md`, "Handoff protocol" and "Human decisions").

## 4. Where the project is now (2026-12-31)

Next goal: a first small outside test, by invitation only, with friends and chat, and without any calls (D-505, D-516).

| Feature | In `main` | Being built | Not started |
|---|---|---|---|
| Profiles, discovery, friends, chat, block | Server and app (T-009, T-010, T-032, T-034, T-045); the new look, light and dark (T-054) | | |
| Remove a friend without blocking | Server (T-027) | App: the menu in the chat, and asking again (T-027) | |
| Bio, and a friend request with a ready-made question | Server and app (T-055, D-544) | | |
| Invitation codes | Server and app; needed to join (T-051) | | |
| Deleting one's own account | Server and app; the erasing job with its check, dry run and tests. It is **off**: `ERASING=all` is set by a person on the server, after a dry run there and before the first person joins (T-052, D-639) | | |
| Reports and staff | A report keeps the reported message (T-036); the report form in the app (T-048); the staff command and its menu (T-053); a check whether an urgent report waits unopened (T-051) | | |
| Running a test server | The set for one machine, tried on this computer only (T-051, D-630). Nothing is deployed | | Choosing the hosting, a human decision; then the first deploy |
| Many sign-ins at once | A waiting line in front of the sign-in check (T-056, D-614) | | Measuring it on the real server, once there is one (D-613) |
| Files | A store at the server, **off** and used by nothing (T-056) | | Any use of it |
| Friend calls | Server and app call control; **off for users** (T-015, T-019, T-029, T-030) | | Client rework for the consent switch; it waits (T-028) |
| Audio on real phones | Call token over `ws://` on loopback, development builds only (T-039) | Two-phone setup, audio over one TCP port, microphone in the call room (T-020, T-039) | Android audio bridges, then the two-phone proof (T-039) |
| Practice calls | Server and screens; **off** for users (T-041) | | |
| Staying signed in | Renewal, sign-out, a new account on the same phone (T-033, T-048) | | Recovery by email; whether it ships with email sign-in is not decided |
| App survives new server fields | Replies, events and call replies (T-042) | | |
| Push | Message shapes and the server's queue; nothing is sent yet (T-016) | | Sending to phones (no task yet); delivery that survives a restart (T-017) |
| Email sign-in, open-to-talk, clubs | Open-to-talk is only a reserved word that the rule refuses (D-276) | | All of it (no task yet) |

Live state: open pull requests on GitHub, and `ship/decisions.md` on the `ship-ledger` branch.

## 5. Next steps, in order

Decided: the first outside test comes first, with the smallest safe set (D-494, D-505). Audio on real phones (T-039) comes before the
T-028 app work (D-270).
The rest of the order is **not decided**, proposed in `plan-v2/execution-plan.md` (Plan 0 and 2.2):
1. The first outside test, and the repairs it shows to be needed.
2. Audio proven on two real Android phones (T-020, T-039).
3. Foundations: email codes, push, hosting.
4. Practice calls for users. 5. Open-to-talk. 6. Clubs with text. 7. Club voice. 8. Private clubs.

## 6. What NOT to build or switch on yet

| Item | It waits for |
|---|---|
| Practice calls switched on | T-041 S1 to S6 merged, confirmed email for both people, the legal and age-signal work, and a separate human yes (D-276) |
| Friend calls at the server | Off by a switch for the first outside test (D-516) |
| Microphone for users | Measurements on phones, iOS too (D-272) |
| Consent switch and Call button | T-028 app work, F-T-030-1981 to 1984, then the server's move to consent version 3, and a separate human yes (D-265, D-269) |
| Open-to-talk | Its own task; until then the rule function refuses it (D-276). Push first (D-251). Three practice calls in good standing (D-250); what counts as good is not decided |
| Clubs, group rooms, group chat | Their own rule change in `PROJECT.md` (Rules, "Product rules") |
| Voice rooms hosted by members | Legal advice (D-250) |
| Creating a club | Confirmed email (D-252) and enough followers (D-249), at most 25 (D-250). Neither exists; the percentage and minimum are not decided (D-249) |
| Images or links in posts; recording; polls about named people | Posts are text only at first; no recording at launch; polls never name people (D-250) |
| New token at renewal, maximum sign-in age | Decided together with email recovery, before the first outside tester (D-269) |
| Longer practice calls | Not in the first version (D-276) |
| Events that survive a restart | T-017, before beta (Rules, "M1 delivery model") |
