# T-023 slice 2: design consult verdict (read-only)

## Context
The T-023 slice 2 implementer asked three design questions before writing tests: the cleanup record (F-T-010-6, F-T-010-7, D-024), the SessionScope shape (F-T-023-154, parkedModules) and how AuthController hooks in (A5d, A6a-d). Checked against `sessionStore.ts`, `authController.ts`, `App.tsx`, `SignedInApp.tsx`, `ConsentToggle.tsx`, `consentSync.ts`, `sync/resource.ts`, `api/client.ts`, the acceptance tests and findings T-010.9 / T-023.3. Nothing is edited here; the implementer does the work.

## 1. Cleanup record: CONFIRM, with five changes
a. **Clear and replay must use the same routine.** `clear` writes the merged record, then applies it with the routine replay uses. The session key is deleted when the ending session is `owns`. Otherwise it is deleted only while the stored token is in the merged owners (or the stored value does not parse). Why: the OR-ed `sessionKey` would otherwise make a non-owning clear delete the key unconditionally, which erases the live session.
b. **Prune the owners at merge.** `ownerTokens` = the ending token, plus the stored token if the old record covered it (it is in the old owners, or the old record has no owner or cannot be read) and it is not the live token. Why: an ended token is never written again (`save` drops sessions that are not live), so only the stored one can matter. Pruning keeps the list at 2 tokens or fewer, which fits the SecureStore size limit; tokens are up to 90 characters. It also resolves a record with no owner, so it cannot erase a session saved later. If `SESSION_KEY` cannot be read at merge time, keep old owners ∪ the ending token.
c. **Delete every listed quiet window before the record.** Clear and replay both delete `quietAccountId` and `earlierQuietAccountIds` before deleting the record. The live account is never listed. Why: otherwise B's successful clear retires the record and leaves A's quiet window on disk.
d. **Legacy parsing.** Use a strict object with all owner fields optional. New writes use only `ownerTokens`, never together with `ownerToken`. Normalise like this:
   - `ownerTokens` as written;
   - `ownerToken: "<token>"` becomes a one-token list;
   - `ownerToken` null or absent means no owner.
   With no owner: `sessionKey: false` never touches the session key (F-T-010-7, A5f). `sessionKey: true` erases whatever is stored, which was its meaning at 42ce539; accept that, since M1 has no users. A record that does not parse still means "erase the session".
e. **A failed read of `CLEANUP_KEY` at merge time** is treated as an old record with no owner and `sessionKey: true`, resolved as in (b). It is never dropped.

Answer to the check: with (a) and (b), a stale record cannot erase a newer session. Newer tokens are never in the owners, and a record with no owner is resolved at the next merge. Only a pre-owner legacy record with `sessionKey: true` and a double read failure stay without an owner. Once the merged record is on disk, no signed-out token stays there: every ended token that can still be on disk is in the owners. The window before the record is written is the documented known window.

## 2. SessionScope: CONFIRM, with five changes
a. **Owned objects implement `ScopeOwned { finish(): Promise<void>; close(): void }`.** Don't call it `drain`, because `Resource.drain()` already exists as a private method.
   - Add `Resource.close()`. It is terminal: it cancels the backoff and VERIFY_WAIT timers and drops the desired entries. Every later completion is ignored and starts nothing (A6a).
   - Add `Resource.finish()`. It makes no reads (owed, verification or refresh), takes no hints and accepts no intents. It awaits the in-flight write without resending it, sends all pending fields once, and is done whatever the outcome.
b. **`owned(key, create)`.**
   - `create` receives `{ api (pinned), bus }`.
   - On a draining or closed scope it returns `null`; it never throws during render, and `ConsentToggle` renders nothing.
   - Keys look like `consent:<friendshipId>`.
   - The typed accessor `consentSyncFor(scope, friendshipId)` lives in `consentSync.ts`, so the cast is in one place and App.tsx still imports no parked module.
c. **The owned `ConsentSync` subscribes to `scope.bus` when it is created and unsubscribes on `close`.** `ConsentToggle` only calls attach, detach and load. Why: section 1 says detaching stops notifications only. A subscription per mount drops hints for a detached resource that has a write in flight (rule 4, F-T-018-303). If this flips a committed D-053 `it.failing`, report it; do not go back to the subscription per mount.
d. **The scope's pinned client is `forSession(token, { onUnauthorized })`.** The callback closes the scope synchronously, then forwards to the controller. Why: today the pinned client forwards to `AuthController.sessionRejected`, which does nothing while signing out. Also, `Resource` treats a 401 as an unambiguous refusal and then sends the next pending entry, which breaks section 6 step 3. `client.ts` is in the allowed files.
e. **Re-point `behaviour.test.ts:192`** by building the scope from the same api and bus fakes; its assertions stay unchanged.

## 3. AuthController hooks: CONFIRM, with six changes
a. **Call `opened(session)` before the state update that publishes signedIn**, in both `register` and `load`, so the first SignedInApp render already has its scope. Invariant: at most one scope is not closed.
b. **`ending(session, "rejected")` closes the scope synchronously inside the call.** The controller switches to signedOut without awaiting it.
c. **`signOut` starts `ending` in the same tick as `store.clear`** and waits on `Promise.allSettled`; an `ending` that rejects counts as settled. `retrySignOut` re-runs only `clear` and never drains a second time.
d. **Clear the drain timer when `finish` settles.** On timeout, call `scope.close()`.
e. **Save status.**
   - A session restored by `load` is "saved"; `register` sets "pending".
   - The pending notice must not claim a failure: add `STORAGE_SAVING_TEXT = "Saving your sign-in on this phone…"` (info tone). A failed save keeps `STORAGE_SAVE_TEXT` (error tone).
   - A stale completion (a different generation or token) changes nothing.
f. **Slice size.** If the slice goes over about 400 non-test lines, split it into 2a (store merge, A5e-f) and 2b (scope, A5d, A6a-d) and ask the orchestrator first.

## Tests the implementer must add
1. Non-owning merge: A's delete fails and its record stays, B registers and saves (live), then a direct `store.clear(C)` with C not live. B's key is still on disk and a restart restores B.
2. Record with no owner is resolved: seed `SESSION_KEY=A` and `CLEANUP_KEY={sessionKey:true, quietAccountId:null}`, with no `load`. `clear(A)` runs with one failed session delete, then `save(C)` succeeds. A restart restores C.
3. Earlier quiet windows: A is rejected and both its session delete and its quiet delete fail once. B registers and signs out successfully. Afterwards there is no record, A's and B's quiet keys are gone, and a restart ends signedOut.
4. Size bound: three sessions in a row are rejected with a failed delete each. Every record holds 2 `ownerTokens` or fewer, and a restart ends signedOut.
5. 401 during the drain: an enable is in flight and a disable is pending at sign-out, and the enable's reply is a 401. `setCallConsent` is called exactly once, and registration is shown once cleanup settles.
6. `retrySignOut` after a failed clear: the PUT count does not change (no second drain).
7. Stale save: A's save completes after A signs out and B registers. B's save status and notice do not change.
8. Detached hint: an owned consent resource with a write in flight and no view still holds a `consent.updated` hint.
9. R2-5 from `ship/reports/review-artifacts/T-023/s1-r2-opus/opusR2.test.ts` (F-T-023-154).

## Sentences to add to client-sync.md
- Section 1, after "Unmounting only unsubscribes; …": "Screens get a synced object only through `scope.owned(key, create)`: one object per key until the scope closes, and none from a draining or closed scope. The owned object, not the screen, subscribes to the scope's `EventBus`."
- Section 6, step 3, append: "The scope's pinned client reports a 401 to the scope before the reply reaches the resource, so the scope closes before any further pending entry is sent."
- Section 6, new bullet after "Restart guarantee": "**Cleanup record (F-T-010-6, F-T-010-7, D-024):** a cleanup never replaces an unfinished record; it merges into it. The record lists the ended session tokens that may still be on disk (the ending one, plus the stored one if the old record covered it) and every ended account whose quiet window may remain (never the live account). Clear and replay apply it with one routine: the shared session key is erased when the ending session is live, and otherwise only while it holds a listed token or cannot be parsed; every listed quiet window is deleted before the record is. A record without owner fields (from an earlier build) keeps its meaning: `sessionKey: false` never touches the session key; `sessionKey: true` erases whatever is stored."
- Section 6, "Save status", append: "While the save is pending the notice says the sign-in is still being saved; only a failed save says it could not be saved."

## Verification
From `projects/yaarian/`, run `npm run typecheck`, `npm run lint` and `npm run test:m1`. A5e and A5f flip from `it.failing` to `it`. Tests 1-9 above pass. `parkedModules.test.ts` and `behaviour.test.ts` "consent switch" stay green. Then run `bash scripts/check.sh`.
