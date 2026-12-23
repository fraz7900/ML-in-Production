# Yaarian project map

Read this before you start: it shows what your task is part of. It decides nothing. If it disagrees with `PROJECT.md` or
a newer decision, they win; tell the orchestrator (D-283). How sources are named:
- `D-NNN`: the decision log, `git show origin/ship-ledger:ship/decisions.md`.
- **Rules**: `PROJECT.md`, section "yaarian". **TB1** to **TB7**: `docs/threat-model.md`, "Trust boundaries".
- **Plan**: `plan-v2/execution-plan.md`, outside this repo. A plan is not a decision.
- **not decided**: no logged decision exists. Do not build on it; ask.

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
All parts except `rooms` read the signed-in account through `auth`; `rooms` does so through `calls`.

| Part | What it does | Also depends on | Easiest to break |
|---|---|---|---|
| `auth/` | Accounts, sessions, who is asking | `catalog`, `limits`, `admission` | No token in a URL or log (TB1). No account row lock (`tasks/T-033.md`, "Rules") |
| `profiles.ts` | Own profile, discovery, reading a profile | `catalog`; reads the blocks table | Filtered browsing only, never a suggested partner (TB6) |
| `friends.ts` | Friend requests and friendships; pair locks used by others | `catalog`, `delivery` | Fixed prompt, no free text (Rules, "Product rules") |
| `chat.ts` | Messages between friends | `friends`, `consent`, `delivery` | No message before a request is accepted (TB2) |
| `consent/` | Private call switch for each friend, warm-up | `friends`, `delivery` | A friend must not learn of a switch-off, also not from timing (D-143). Switching off never ends a live call (D-147) |
| `calls/` | Ring, accept, end | `consent`, `friends`, `rooms/media`, `delivery` | Only the session that accepted gets the callee's token (D-112) |
| `rooms/` | LiveKit rooms, tokens, join checks, clean-up | `calls`, `consent`, `friends`, `delivery`, LiveKit | Token expiry does not end audio, so every join is checked (D-004). Uncertain clean-up is never settled by a timer (D-001) |
| `safety/` | Block and report | `calls`, `friends`, `delivery`; reads messages, deletes consent rows | A block ends the call and stops new requests (TB4) |
| `delivery.ts` | WebSocket events, push queue | `auth`, `consent/warmup`, `admission`, `limits` | Events are hints and can be lost; the app must re-read over REST (Rules, "M1 delivery model"). No push sender is connected |

`calls` and `rooms` import each other, and `consent` feeds both: read all three before you change one. Redis is used only
for rate limits (`limits.ts`). Table changes go in `services/backend/migrations/`.

**App: `apps/mobile/src`.** Talks to the backend only through `api/` and `events/`.

| Part | What it does | Also depends on | Easiest to break |
|---|---|---|---|
| `api/`, `events/` | REST client; live events | `packages/shared`, `serverData.ts` | Unknown reply fields are dropped, never stored, shown or logged. The server stays strict (D-260) |
| `session/`, `sync/` | Stored sign-in; data tied to one session | `sync` on `session`, `api`, `events`; `session` on `viewmodel` | Work left over from an old sign-in must never reach a new account (`SignedInApp.tsx`) |
| `viewmodel/`, `hooks/` | Screen logic without layout | `api`, `events`, `sync`, `calls` | No private detail in error text (TB5) |
| `screens/`, `ui/` | What people see | `viewmodel`, `hooks`, `api`, `events`, `sync`, `session`, `calls` | The consent switch and Call button stay hidden (D-143, D-265) |
| `calls/` | Call control, microphone, LiveKit | `api`, `events`, `sync`, `config`, LiveKit | `NATIVE_CAPTURE_ENABLED`, `CALL_ACCEPT_ENABLED` and `CALL_START_ENABLED` stay `false` (`tasks/T-039.md`, "Rules for every slice") |

**Infra: `infra/`.** Docker files for local Postgres, Redis and LiveKit. The backend and the end-to-end scripts in `scripts/`
depend on it. Easiest to break: everything stays on 127.0.0.1 (Rules).

**Ship tooling (repo root).** `shipctl`, `ship/`, `scripts/`: tasks, reviews, checks. All work depends on it. Easiest to break:
workers never edit the ledger, and nobody pushes to `main` (`PROJECT.md`, "Handoff protocol").

## 4. Where the project is now

| Feature | In `main` | Being built | Not started |
|---|---|---|---|
| Profiles, discovery, friends, chat, block | Server and app (T-009, T-010, T-032, T-034, T-045) | | Unfriend: contract only (T-027) |
| Reports | A report keeps the reported message (T-036) | | Staff tool (no task yet) |
| Friend calls | Server and app call control; **off for users** (T-015, T-019, T-029, T-030) | | Client rework for the consent switch; it waits (T-028) |
| Audio on real phones | Call token over `ws://` on loopback, development builds only (T-039) | Two-phone setup, audio over one TCP port, microphone in the call room (T-020, T-039) | Android audio bridges, then the two-phone proof (T-039) |
| Practice calls | Contract only; **off** (T-041) | Database tables (T-041) | Server parts for calls, rooms, safety and requests (T-041); screens (no task yet) |
| Staying signed in | Contract (T-033) | Server renewal and sign-out, then the app side (T-033) | Account recovery: comes with email sign-in |
| App survives new server fields | Replies and events (T-042) | Call replies (T-042) | |
| Email sign-in, push, open-to-talk, clubs | | | All of it (no task yet) |

Live state: open pull requests on GitHub, and `ship/decisions.md` on the `ship-ledger` branch.

## 5. Next steps, in order

Decided: practice calls (T-041) and audio on real phones (T-039) come before the T-028 app work (D-270).
The rest of the order is **not decided**, proposed in `plan-v2/execution-plan.md` (Plan 0 and 2.2):
1. Repairs, including session renewal and sign-out (T-033).
2. Audio proven on two real Android phones (T-020, T-039).
3. Foundations: background jobs, email codes, push, hosting, account deletion, a staff tool.
4. Practice calls for users. 5. Open-to-talk. 6. Clubs with text. 7. Club voice. 8. Private clubs.

## 6. What NOT to build or switch on yet

| Item | It waits for |
|---|---|
| Practice calls switched on | T-041 S1 to S6 merged, confirmed email for both people, the legal and age-signal work, and a separate human yes (D-276) |
| Microphone for users | Measurements on phones, iOS too (D-272) |
| Consent switch and Call button | T-028 app work, the server's move to consent version 3, and a separate human yes (D-265, D-269) |
| Open-to-talk | Its own task; until then the rule function refuses it (D-276). Push first (D-251). Three practice calls in good standing (D-250); what counts as good is not decided |
| Clubs, group rooms, group chat | Their own rule change in `PROJECT.md` (Rules, "Product rules") |
| Voice rooms hosted by members | Legal advice (D-250) |
| Creating a club | Confirmed email (D-252) and enough followers (D-249), at most 25 (D-250). Neither exists; the percentage and minimum are not decided (D-249) |
| Images or links in posts; recording; polls about named people | Posts are text only at first; no recording at launch; polls never name people (D-250) |
| New token at renewal, maximum sign-in age | Decided together with email recovery, before the first outside tester (D-269) |
| Longer practice calls | Not in the first version (D-276) |
| Events that survive a restart | T-017, before beta (Rules, "M1 delivery model") |
