## What changes for the person
When a friend blocks the caller or callee during or just after a call, the friend disappears from the friend list right away. Previously the call screen could flip from the person's handle (e.g. `"sam"`) to `"Your friend"`, revealing that a block had happened (F-T-041-822, D-345). Now the call screen keeps showing the last name found for that peer until the call screen is dismissed.

- If the friend's name arrives late, it still replaces `"Your friend"`.
- If the friend changes their handle during the call, the newest found name wins; only a missing friend never replaces a shown name.
- Once the call screen closes, the kept name is forgotten so a later call with the same person starts fresh from the friend list.
- A subsequent call with a different person never inherits the previous person's name.
- Opening or closing a chat while a call is shown no longer remounts `CallLayer` or drops the kept name (F-T-041-1001).

## How it works
- Added `projects/yaarian/apps/mobile/src/viewmodel/peerLabel.ts` with `UNKNOWN_FRIEND` and the pure helper `nextPeerLabel(kept, peerId, found, shown)`, keyed by `peerId` (not `gen`, because `gen` advances when a call ends).
- Updated `projects/yaarian/apps/mobile/src/ui/CallLayer.tsx` to store the kept `{ peerId, name }` in a component-local `useRef<PeerLabel | null>(null)` across call states and post-end until the overlay is hidden (`snapshot.phase === "idle" || !snapshot.overlay`). No global state, no new store, no React state mutation, and no new request, event, or contract change.
- Updated `projects/yaarian/apps/mobile/src/SignedInApp.tsx` to give the single `<CallLayer>` element a fixed `key="calls"` (with a comment explaining why it must stay). Because `SignedInApp` renders `callLayer` at different sibling indices in the chat and tabs branches, the fixed key keeps React from unmounting and remounting `CallLayer` when a chat opens or closes during a call.

## Tests
1. `projects/yaarian/apps/mobile/__tests__/peerLabel.test.ts` (red-first against the real `CallLayer`):
   - **Test 11:** (a) friend leaves the list during the call; (b) friend leaves after call ends (`gen` moves on); late-arriving name replaces `"Your friend"`; handle change updates to newest name and keeps it if removed; next call with someone else never inherits the old name; dismissing forgets the name for a later call with the same person.
   - **Test 12 (`CallLayer` level):** `call.ended`, `call.declined`, and `call.cancelled` trigger neither `listFriends` nor `getProfile`.
2. `projects/yaarian/apps/mobile/__tests__/signedInAppCallLayer.test.ts` (red-first against the real `SignedInApp` via `mountShimmed`):
   - Applies React's reconciliation rule along the full path from root to `CallLayer` (matching `type` and `key`, or sibling index counting `null` and `false` as places) to decide whether the `CallLayer` instance is reused or recreated.
   - **F-T-041-1001 cases covered here:** redraw control without changing view; case A (close chat after block and reload); case A2 and its no-block control (leave and reopen chat); case B (`block.applied` reload before chat closes); case B2 (the chat closes and the new list is there in the same drawing; stricter than the app, where the answer comes later and the name survives even without the key).
   - **Reviewer cases only covered by the reviewer's real-renderer test (`test-renderer`):** `React.StrictMode` double-invocation check, list-fails-then-succeeds-then-fails check using the real `useLoader`, real DOM/button press traversal for `"ali"` / `"Back"` / `"Block"` with an in-flight `api.block()` promise, and the real-reconciler `useEffect` check below.
   - **Test 12 (`SignedInApp.tsx` `onEvent`, F-T-041-1002):** `call.ended`, `call.declined`, and `call.cancelled` trigger neither `friends.reload` nor `api.getProfile`, with a positive control showing `friend.request.updated` (`accepted`) and `block.applied` do reload the friend list.

Breakage checks (each run once and reverted):
- `peerId` check removed -> next-call test in `peerLabel.test.ts` failed.
- Name kept when `!shown` -> screen-close test in `peerLabel.test.ts` failed.
- Fallback `"Your friend"` allowed to replace a kept name -> 4 assertions in `peerLabel.test.ts` failed.
- Temporary `api.listFriends()` on `phase === "ended"` in `CallLayer` -> all 3 cases of test 12 in `peerLabel.test.ts` failed.
- Missing `key="calls"` in `SignedInApp.tsx` (red-first run at `9b207f7f`) -> A, A2, B, and B2 in `signedInAppCallLayer.test.ts` all failed (in B2 only because the faked list answers at once) (`Received: "Your friend"`).
- `call.ended`, `call.declined`, and `call.cancelled` added to `onEvent` reload condition in `SignedInApp.tsx` -> all 3 cases of test 12 in `signedInAppCallLayer.test.ts` failed (`Expected: 0, Received: 1`).
- `useEffect(() => { if (over) void api.listFriends(); }, [over, api])` in `CallLayer.tsx` -> **not caught** by `signedInAppCallLayer.test.ts` because `mountShimmed` runs `useEffect` only once on mount. Covered when the reviewer runs their real-renderer test.

## Not covered / Limits
- Practice partners who are not friends still show `"Your friend"` because names currently come from the friend list only (design row 19). That belongs to the future screens slice.
- When the phone has ended the app, nothing is kept in memory; the call screen does not come back at all.
- No existing tests were modified.
