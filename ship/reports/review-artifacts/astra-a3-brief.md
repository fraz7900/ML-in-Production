# Astra review A3 (server): too old, limits of connections, the image

Read `astra-common.md` beside this file first. Database: `yaarian_astra_a3_test`. Scratch: `data/astra-a3/`. **This group is mostly reading** (D-518): the Opus reviews have sent dozens of kinds of raw and broken requests at the server; do not build such probes yourself. Ordinary tests, ordinary requests, reading Node's, Fastify's and the plugin's own code, and thinking are what is wanted. No docker command except `docker image inspect` and `docker history` of `yaarian-backend:first-test-2` (ask me for each).

Yaarian is a friends-first calling app. Its server will stand on one rented machine behind a front door, reachable from the internet, for a small test.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| T-051 H12a too old | a1255c39..811a3015, repaired 811a3015..7d86b119 | F-T-051-311 to 320 | `data/t051-h12a-astra-r1.json` (head `7d86b119`) |
| T-051 H15 | 7d86b119..aecfa7a5 | F-T-051-321 to 325 | `data/t051-h15-astra-r1.json` |
| T-051 H15b | aecfa7a5..af4b4985 | F-T-051-326 to 330 | `data/t051-h15b-astra-r1.json` |
| T-051 H1, H2 build, readiness | fdbfc5f8..fa27d004 | F-T-051-331 to 335 | `data/t051-h1h2-astra-r1.json` |
| T-051 H1b to H1e image | fa27d004..422b2983 | F-T-051-336 to 345 | `data/t051-h1e-astra-r1.json` |

**Decisions:** D-496, D-501, D-505, D-516. **Contract:** `packages/shared/src/access.ts` at `f6128ce2`. **Briefs:** `T-051/h12-brief.md`, `h12a-fix-brief.md`, `h15-brief.md`, `h15b-brief.md`, `h1-h2-brief.md`, `h1-fix-brief.md`, `h1d-brief.md`, `h1e-brief.md`. **Opus results:** `t051-h12a-opus-r1`, `-r2`; `t051-h15-opus-r1`, `t051-h15b-opus-r1`; `t051-h1-`, `h2-`, `h1b-opus-r1`, `t051-h1c-opus-r2`, `t051-h1d-`, `h1e-opus-r1`. The joined version `f6128ce2` holds the image line as picked commits.

**Questions**
1. The list of routes for an app that is too old, against `access.ts`, one route after the other at `f6128ce2`: is anything refused that protects, or open that begins something new?
2. The rules for connections as they stand in `app.ts`: do they still hold after an update of Node or of the plugin, and would our tests notice? Is there an ordinary client (an old phone, a phone on a train, a proxy with long-lived connections, a health checker) that they harm?
3. The stop: what is lost in the 30 seconds and after them, seen from the person: a message that was sent, a registration, a deletion, a block, a report?
4. `/readyz` and `/healthz`: what will the machine's watcher and the front door conclude from them, rightly and wrongly, in a night when Redis restarts, the disk is full, the database is read-only, the clock jumps?
5. The image: what would you check before you let it run where people's chats are, that nobody has checked? Updates of the base image: who notices when one is needed?
6. The front door does not exist yet (T-051 H3). Write the list of what it must do and must not do, from what you have read in the server: headers, limits, timeouts, logs, WebSocket, paths that must never pass.
