# T-041 S6, revision 5: what changes for you

Line numbers are those of `f96cd1d4`. **[new]** = not in revision 4; the rest you need for S6-0 anyway, so that one list is enough.

## 1. Contract S6-0, word by word

### `packages/shared/src/talk.ts`
1. **[new] `:47-50`, the comment on `TalkRequestCreate`.** Put this in its place:
   > `POST /v1/talk-requests`. The key belongs to the signed-in requester. Sending it again with the same choice (person, kind, language, prompt) returns the same request, as it is now; with a different choice it is a 409 `conflict`, never a request to somebody else. This holds as long as the server keeps the request: at least 24 hours after `createdAt`. After that the same key makes a new request. So a client throws its key away 60 seconds after it first sent it, with or without a reply, and then reads its list of requests instead of repeating.

2. **`:26`, the comment on `TALK_REQUEST_TTL_SECONDS`.** Put this in its place:
   > Default time a request stays open. The server stamps it into `expiresAt`. `expiresAt` minus `createdAt` is the length: a client counts it from the arrival of the reply, the event or the list, never against the phone's clock. Only the server's word ends a request.

3. **`:59`, the last sentence of the comment on `TalkRequestStatus`** ("A refusal because of the other person is always 409 `not_available`, whatever the reason."). Put this in its place:
   > If the requester cannot see the other person's profile, or the language is not in it, the refusal is always 409 `not_available`, whatever the reason. If the profile is visible but the other person cannot or does not want to be asked now, the server stores the request, never shows it to them, and lets it run out: the requester reads `pending`, then `closed`, as after no answer.

4. **After `TalkRequestStatus`, new:**
   ```ts
   /**
    * The fixed codes of the talk routes, in the body `{ error }` with status 409, for the two limits 429. `not_available` is
    * about the other person and never says why. The other four are about the person who acts. `practice_off` means switched
    * off or barred, and does not say which. The server's error type, its log and the app's decoder take the codes from here.
    */
   export const TalkRefusalCode = z.enum(["not_available", "email_not_confirmed", "practice_off", "day_limit", "person_limit"]);
   export type TalkRefusalCode = z.infer<typeof TalkRefusalCode>;

   /** `GET /v1/me/practice`: whether I can ask and be asked. The first reason that holds, about me alone. */
   export const PracticeOwnState = z.strictObject({ state: z.enum(["ready", "practice_off", "email_not_confirmed"]) });
   export type PracticeOwnState = z.infer<typeof PracticeOwnState>;
   ```
   The sentence about the three places (error type, log, app) is [new].

5. **`:159`, the comment on `blockedEitherWay`:**
   > Either account has blocked the other. At the request stage also: the recipient has blocked a closed account of the requester's line (T-048). Not at accept and later.

6. **`PracticeRequestFacts`**, before `languageShared`:
   ```ts
   /** The requester can see the recipient's profile, by the same rule as `GET /v1/profiles/:id`. */
   otherReachable: z.boolean(),
   ```
   and the comment on `withinLimits`:
   > The requester is under the server's limits on requests (open at once, per day, and to this person), and the recipient under the limit on open requests shown to them.

7. **`PracticeAcceptFacts`**, before `languageShared`:
   ```ts
   /** The requester still has a sign-in, or the two are friends. */
   otherReachable: z.boolean(),
   ```
   and at the end of the comment on `withinLimits`: "The recipient's limit on open requests does not count here."

8. **`CallRefusalReason`:** `"not_reachable"`, after `"language_not_shared"`.

9. **`practiceDecision`:** in `request` and in `accept`, directly before the line with `languageShared`: `[!facts.otherReachable, "not_reachable"],`

10. **[new] `:362`, "read all facts in one statement, after its last lock wait".** Keep it and add:
    > , and let nothing after them wait for a lock, except the INSERT of the call at an accept: behind it the server reads the facts about the two people once more;

### `packages/shared/src/signaling.ts`
11. `ServerEvent`, after `friend.request.updated`:
    ```ts
    z.strictObject({ ...envelope, type: z.literal("talk.request.received"), request: TalkRequest }),
    z.strictObject({ ...envelope, type: z.literal("talk.request.updated"), request: TalkRequest }),
    ```
    and the two names at the same place in `SERVER_EVENT_TYPES`. v2 takes them over by itself.
12. "Delivery rules", after the line on `friend.request.*`:
    > - talk.request.received: to the recipient, and never for a request that is stored but not shown to them.
    > - talk.request.updated: to both sides, but never to the recipient of a request that was not shown to them, and not to an account that has just been closed.

### `packages/shared/src/notifications.ts`
13. `:21`, at the end of the comment: "Not used in the first version (D-409)."

### Tests and list
14. `contracts.test.ts:745` and `app:../__tests__/unknownFields.test.ts:249`: two events more. `talk.test.ts`: the new fact at both stages, and the five words.
15. `ship/critical_paths.txt`: `projects/yaarian/services/backend/src/talk/**` (the user merges).

### Not in the contract, but it hangs on it [new]
| Where | What | Slice |
|---|---|---|
| `services/backend/src/http.ts:16` | `HttpError.code` also takes `TalkRefusalCode` | S6a0 |
| `services/backend/src/logging.ts:9` | the set `errorCodes` also takes `TalkRefusalCode.options`. **Astra did not name this place:** without it the log does not know the word | S6a0 |
| `apps/mobile/src/api/errors.ts:17-21` | `ErrorBody` and `ApiErrorCode` also take `TalkRefusalCode`. Until then the app reads the words as `internal`. It must be in before the switch | screens |

## 2. The list of 21 points
| # | Change |
|---|---|
| 1 | Two requests at the same moment never block each other for good and never pass a limit. Slice S6a0 comes in |
| 2 | The words stay; the number for each day is now exact |
| 3 | Old requests are deleted, not before 24 hours. Still waits for question 6 |
| 10 | The waiting text is a sentence of the user's (question below); first look after 5 seconds; no repeat after 60; the app knows the five words |
| 12 | Goes to S5e (D-449) |
| 15 | Also measured with several people asking the same person at once |
| 19 | T-025, at least a written, tried procedure with a named person (D-449) |

Number 4 only gets its reference to D-449. All others stay word for word.

## 3. Slices
**Out of date since [R5b]:** the slices are cut anew, the table in section 13 of the design counts. Section 14 there has a third question to the user. Contract items 2, 4 and 10 follow F-T-041-1784 to 1786, in the orchestrator's words.

| Slice | Change |
|---|---|
| **S6a0, new**, before S6a1 (about 180 lines) | Migration 031, `lockTalkKeys` in `db.ts` with its entry and its rule in the scan, the five words in `http.ts` and `logging.ts`. It takes this out of S6a1, which would otherwise pass 400 lines by far |
| S6a1 (about 400) | Talk keys, waiting for the rows, the 2 s budget, 400 for oneself; tests 6b, 6c, 7b, more in 7 |
| S6a2 | Only waits for S6a1 as before |
| S6b (about 370) | The block takes its rows by id; test 7 behind the real sweep and the real cancel; decline and cancel judge the time after the row |
| S6c (about 430, the largest) | The end of a request is judged once and before B's own state; tests 8 and 10 grow |
| S6e | Index `(recipient, created_at)`; the case with 30 a day in test 6b |
| S6f | `TALK_REQUEST_RETENTION_HOURS` at least 24, else the server does not start |
| Screens | Times of reading, throwing the key away, the five words, the waiting sentence |

Order: S6-0, S6a0, S6a1, then S6a2 beside S6b, S6c, S6d; S6e after S6c, S6f after S6b and the answer.

## 4. Two questions to the user, ready to send
1. **How long do we keep old practice requests that led to no call?** They say who asked whom, and when. (a) 30 days, recommended: a complaint about pestering can be looked into. (b) 24 hours: less is stored, but a complaint can no longer be checked.
2. **What does the app say while somebody waits for an answer?** The other person may never get the request, and the app must neither promise an answer nor give that away. (a) Recommended: "Waiting for {name}. They may not see this right now. You can cancel at any time." (b) "Your request is open for one minute. {name} may not see it right now."
