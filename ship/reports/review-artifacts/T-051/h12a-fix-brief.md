# T-051 H12a fix: an app that is too old can still reach what protects (F-T-051-61)

The fault is in my contract, not in your slice: it named the acts that are never refused, but not the reads that lead to them. After a new start such an app got only as far as "Try again" and "Sign out". The contract is repaired (H10-0b): read the second half of `access.ts` again.

**Same branch**, `agent/T-051-h12a-too-old`, on top of `4c44c234`: a plain merge of `agent/T-051-h10-0b-contract` (its head is in my message), `npm run build:shared`.

1. Red test first: as the contract says it, a person with an app that is too old starts the app, reads what they need, and blocks, reports (with a message from the chat), declines a friend request and a talk request, takes a consent back and switches calls and practice off; each from the beginning to the end over HTTP.
2. The one list gets these reads, by method and route: the own profile, call settings and practice state; the friendships, their messages and their consents in every version of the API; the friend requests; the talk requests, all and one; the profile of one person. Look through all routes with the contract beside you: what is not something new and leads to an act on the list belongs in; tell me each that you were not sure of.
3. **Stays refused:** registration, a change of the profile, discovery, `GET /v1/catalog` (it is the app's question, needs no sign-in; a test holds both), a new friend request, message, call or talk request. A new route is still refused by default.
4. The body of the refusal is exactly `{ "error": "client_too_old" }`: a test reads the whole body.
5. README and text: the limit "cannot load the list anew" goes away.

About 100 lines. Tests: your file, `auth/**`, typecheck, lint, `check.sh`. No full suite now: two others run server tests. Commands as in `h12-brief.md`. Finish with head, points, results.
