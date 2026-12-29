# A limit on waiting sign-ins (condition D-613): design memo

Design consultant (Opus 5.6), 2026-12-29, head `5a202b08`, read only. Nothing was run. Paths are under `projects/yaarian/services/backend/src`
unless said otherwise. "Computed" and "assumed" mark what I did not read. The slice for phones that leave (`t056-signin-gone-brief.md`) is taken as merged first.

## 1. What bounds a sign-in today

| Step | Bound | Where |
|---|---|---|
| Request arrives, body read | 30 s, 16 KiB. No limit on connections or requests | `app.ts:105-106`, `:209-212` |
| Form of the key | `yr1_` and 43 to 86 letters, else 401 without the database | `auth/routes.ts:24-25`, `packages/shared/src/auth.ts:55-57` |
| Which connections | Every signed-in request is moved to the sign-in pool: 3 connections, one kept for LISTEN once a socket has opened | `admission.ts:116`, `config.ts:65-66`, `auth/revocations.ts:30-50` |
| **Queue for a connection** | **No limit on its length**, first come first served; each waits at most 2.5 s | pg-pool 3.14.0 `index.js:105, 156, 219-231`; `app.ts:162`, `db.ts:19` |
| Whole sign-in | 2 s, only on the consent routes; the others have no deadline | `auth/deadline.ts:25-29` |
| The question itself | 1.5 s, lock 1 s, client 250 ms more | `auth/deadline.ts:7-10`, `auth/session-lookup.ts:40-50` |
| After the sign-in | 2 places per account, then the limits per account | `admission.ts:117-119`, `config.ts:67`, `limits.ts:6-11` |

So everything that counts per person comes after the sign-in. Before it, only the form of the key and the 2.5 s count.
Who else uses the sign-in pool: the upgrade of the events socket, in the same scope (`delivery.ts:371-378`); LISTEN (`auth/revocations.ts:30`);
one recheck per opened socket and one at its expiry, outside the scope (`delivery.ts:402, 476`; `admission.ts:114`); taking files in
(`files/receive.ts:116`); the second question of `DELETE /v1/account` after a 401 (`auth/delete-account.ts:72`). Not `barred.ts`: its second look
runs on the foreground pool (`app.ts:262`).

## 2. The real difficulty, and the options

With phones that stay, the two connections answered 7,929 lookups in about 7.5 s: **about 1,060 a second** (computed from `numbers.json`). At 3,000 a
second about two in three must be refused, whatever the length of the queue. The ordinary person got 28 of 49 because the queue needed time
to fill; in a longer flood it would be about one in three (computed). **A cap changes how long a refusal takes, not who is refused.** Only an
order of service that can tell the ordinary person from the crowd keeps them served.

| Option | Unknown keys | Real keys | Many origins | Cost to an ordinary person | Privacy |
|---|---|---|---|---|---|
| A. Cap and fast refusal | Short queue; the person is still refused about 2 in 3 | Same | Same | Quick 503 instead of a slow one | Nothing new |
| B1. Remember unknown keys | No help: every phone sends a new key | None | None | None | Hashes of wrong keys in memory |
| B2. Form of the key | Exists already; a right form costs nothing to invent | None | None | None | Nothing new |
| B3. Server's own mark (HMAC) in new keys | Very strong, also for a first request | None | Strong | None | New secret, and the making of keys changes |
| C. Fairness by origin, in the server | Good against few origins | Good | Weak | People behind one shared address suffer together | The server would have to learn the IP: against T-051's rule "keep addresses out of the backend" (`T-051/astra-a3/answers.md`, section 6) |
| D. Limit per address before the server | Good against few origins; also protects CPU and log | Good | Weak | Same, if set too low | IP in the machine's memory: question 1 |
| **E. Cap, and keys that signed in before go first** | **Strong: an invented key never gets in front** | Bounded by places per key | **Strong, origin plays no part** | None if known; a first request competes as in A | Hashes of valid keys in memory; the database and `revocations.ts:57-63` hold them too |

## 3. Recommendation: option E

One waiting line in front of the sign-in pool, with two parts. **Front:** keys that this server process has seen sign in. **Back:** all others.
The front is always served first. The memory decides only the ORDER: every request still asks the database, so a sign-out, suspension or
closed account counts at once, as today (TB1). Rules:
1. At most `max - 1` lookups run at once, at least 1 (`pools.preAuth.options.max`; today 2). So the line never takes the connection LISTEN needs.
2. A known key waits in front while it has fewer than 8 waiting there and the front holds fewer than 400. Otherwise it goes to the back; it
   is not refused for that.
3. The back holds 200. When it is full: 503 at once, without the database.
4. Nobody waits in the line longer than 1 s, or than the request's own deadline if that is shorter. A phone that leaves gives up its place at once.
5. A running lookup keeps its place until it has settled, also when its phone has gone.
6. A lookup that returns a session makes the key known. A 401 makes it forgotten. A 503 or 403 changes nothing. At most 10,000 hashes; the
   one unused for longest goes first. Never written, never logged, empty after a restart.

| File | Change | Lines (estimate) |
|---|---|---|
| `auth/sign-in-line.ts` (new) | The class: two queues, the known keys, the numbers | about 75 |
| `admission.ts` | One line per app, made in `registerAdmission` (`:79-80`), put in the scope, used round `:116`; the key's hash as a parameter | about 10 |
| `auth/routes.ts` | Hands over the hash (`:26-27`) | 2 |
| Tests, and a short paragraph in the backend README | | about 200 |

No package, setting, migration or contract change. `auth/**` is a critical path (`ship/critical_paths.txt:13`): two reviews.

Why these numbers (computed at 1,060 lookups a second; constants in one place):
- 400 in front is at most 0.4 s of waiting, 200 at the back 0.2 s more. Together 600 instead of about 7,500.
- 8 per key: one phone rarely has more requests open at once (assumed; the builder counts them at app start). A stranger with 20 real keys
  holds 160 places, about 0.15 s. Real keys are scarce while an invitation is required (`config.ts:154-167`).
- 1 s: with the pool's 2.5 s behind it, the longest wait is 3.5 s, against 2.5 s today, and only when the database hangs: in a flood the
  line keeps the pool's own queue at a few entries. 10,000 hashes are a few megabytes at most.
- **Check on the real server:** 600 divided by its measured lookups a second must stay below 1 s. Below 600 a second, lower both caps.

What the refused phone gets: **503 `{"error":"internal"}`**, as today, with the existing log word `database_pool_full` (`http.ts:18-22, 36`;
`app.ts:266`). Not 429: that would blame the person. Never 401: the app erases its key on our own 401 (`auth/barred.ts:1-2`).
The app already deals with it (`apps/mobile/src`): 503 `internal` is a known pair (`api/errors.ts:82`) and signs nobody out (`api/client.ts:262-275`).
The events socket tries again after about 1 s, doubling to 30 s (`events/eventSocket.ts:39-42, 131-142`); renewal after about 16 s
(`session/authController.ts:91-93`); an owed read after 1 s, doubling to 30 s (`sync/resource.ts:369-377`). A first load that fails shows its
error (`sync/resource.ts:364`); I found no automatic repeat for it there. No app change is needed for this slice.
Consent privacy: who is refused depends on the crowd and one's own key, never on a friend. The v3 consent routes hold every reply, a refusal
too, to their 2 s (`consent/v3.ts:219-223`).

## 4. Acceptance tests (events and counts; no sleeping, no speed)

Real Postgres; the test holds the lookups and so decides when one runs. The class takes its numbers as a parameter, so a test can set a long
wait and no slow computer ends it early. "Red": red on `main` with the other slice merged.
1. **Known goes first (red).** A person signs in once. All connections held; 50 unknown keys wait, then the person asks. Release: the person's
   SELECT comes before that of every unknown key still in the line. Count SELECTs; do not measure time.
2. **Cap (red).** Line blocked, 200 unknown keys wait. Number 201 gets 503 while the connections are still held, with no `connect` and no SELECT.
   Then a known key asks: it waits and gets 200 after the release.
3. **Places per key (red).** One known key sends 9: the ninth stands at the back, behind an unknown one that came before it, and still gets its answer.
4. **Order only.** Known key, then sign-out: the next request is 401 and the key is forgotten. The same for a suspension: 403.
5. **No false memory.** A 401 and a 503 make no key known. With the cap on hashes set to 2 in the test, the least recently used goes.
6. **Leaving and time.** A waiting phone leaves: its place is free and no SELECT follows. With a mocked clock the wait ends at 1 s, or at the
   request's earlier deadline. A lookup whose phone has left keeps its running place until it settles.
7. **LISTEN (red).** All running places are taken by held lookups and more wait: `Revocations.listen()` still gets its connection.
8. **Quiet server (green before and after).** One request: the same statements and answer. Mutants that must turn a test red: serve the back first; drop the cap; skip the database for a known key.
Existing tests to watch: those that read `preAuth.waitingCount` (`files/receive.test.ts:203, 223, 615`) expect one waiter and should hold, but tests A and B
of the running slice count waiters in the pool. With the line, most wait before it; the builder adapts the counting, never the claim.

Cells to repeat, first here, then on the real server through its front door:
- `unknownStay` at 1,500 and 3,000, **30 s instead of 5**, person known: 0 refusals expected. Again with a person whose key the server has
  not seen (expected here: about one try in three succeeds), counting tries until the first 200.
- New cell `realStay`, 20 keys at 3,000; `unknownLeave` at 3,000 as a control. Record: refusals of the person, longest line, SELECTs,
  lookups a second, event loop delay, log lines.

## 5. What it does not solve

- **A first request in a flood** (new account, or the first after a restart) competes with the crowd: about 1 in 3 a try at 3,000 a second,
  about 88 % within five tries (computed). One success makes the key known. B3 would close this; the key's form has room for a mark.
- **A flood beyond what Node can answer.** Every request still costs a hash, a reply and a log line. Only something in front of the server helps.
- Many real accounts, or other open routes (`POST /v1/accounts`: 120 a minute for all, `limits.ts:7`). A second server (M1 has one) would have its own memory.

**Question 1 (privacy and hosting, for the user).** May the rented machine's firewall count new connections per internet address, in memory only and never logged?
The hosting design already proposes it (`data/mvp/t051-hosting-design.md:205-209`); I found no decision that approves it.
a) (recommended) Yes, in the firewall only, set generously because many phones share one address. The app's server never sees an address.
b) No. A flood from one computer beyond what the server can answer then takes it down until it stops. c) In our own server; not
recommended, it would have to receive people's addresses.

**Question 2 (scope of D-613).** Is it enough for the outside test that people already known to the server stay served, while a first request in a flood may need several tries?
a) (recommended) Yes; measure it on the real server and decide about marked keys (B3) from that. b) No; build B3 as a second slice before the test.
