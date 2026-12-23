## What changes for the person
When a friend blocks the caller or callee during or just after a call, the friend disappears from the friend list right away. Previously the call screen could flip from the person's handle (e.g. `"sam"`) to `"Your friend"`, revealing that a block had happened (F-T-041-822, D-345). Now the call screen keeps showing the last name found for that peer until the call screen is dismissed.

- If the friend's name arrives late, it still replaces `"Your friend"`.
- If the friend changes their handle during the call, the newest found name wins; only a missing friend never replaces a shown name.
- Once the call screen closes, the kept name is forgotten so a later call with the same person starts fresh from the friend list.
- A subsequent call with a different person never inherits the previous person's name.

## How it works
- Added `projects/yaarian/apps/mobile/src/viewmodel/peerLabel.ts` with `UNKNOWN_FRIEND` and the pure helper `nextPeerLabel(kept, peerId, found, shown)`, keyed by `peerId` (not `gen`, because `gen` advances when a call ends).
- Updated `projects/yaarian/apps/mobile/src/ui/CallLayer.tsx` to store the kept `{ peerId, name }` in a component-local `useRef<PeerLabel | null>(null)` across call states and post-end until the overlay is hidden (`snapshot.phase === "idle" || !snapshot.overlay`). No global state, no new store, no React state mutation, and no new request, event, or contract change.

## Tests
Added `projects/yaarian/apps/mobile/__tests__/peerLabel.test.ts` (red-first against the real `CallLayer`):
- **Test 11:**
  - (a) friend leaves the list during the call: the name stays.
  - (b) friend leaves the list after the call ends (`gen` moves on): the name stays until dismissed.
  - A name that arrives late replaces `"Your friend"`.
  - A handle change during the call replaces the old name; removing the friend afterwards keeps the newest name.
  - The next call with someone else shows their own name (or `"Your friend"`), never the previous person's name.
  - Once the call screen is gone (dismissed), the name is forgotten for a later call with the same person.
- **Test 12:** `call.ended`, `call.declined`, and `call.cancelled` trigger neither `listFriends` nor `getProfile`.

Mutant checks (each turned red and then reverted):
- `peerId` key check removed -> next-call test failed (received `"sam"` instead of `"Your friend"`).
- Name kept when `!shown` -> screen-close test failed (received `"sam"` instead of `"Your friend"`).
- Fallback `"Your friend"` allowed to replace a kept name -> 4 assertions failed (received `"Your friend"`).
- Temporary `api.listFriends()` call on `snapshot.phase === "ended"` -> all 3 cases of test 12 failed.

## Not covered
- Practice partners who are not friends still show `"Your friend"` because names currently come from the friend list only (design row 19). That belongs to the future screens slice.
- No existing tests were modified.
