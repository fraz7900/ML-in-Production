// F-T-030-841. Run from projects/yaarian/services/backend after build:shared.
// node /path/to/pr133-astra-841.test.mjs
// The same fixture ID used in pair() should pass W2. Both parses fail on the submitted ID.
// For the mutation control, in ordering.ts:104 change "offer: { friendshipId,"
// to "offer: { ...{writer}, friendshipId," and run
// ../../node_modules/.bin/vitest run src/consent-ordering.test.ts
// All 27 tests pass despite the extra nonce. Restore with the inverse edit.
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const { OrderedConsentUpdate, OrderedConsentReply, orderedConsentFixtures: f } =
  await import(pathToFileURL(process.cwd() + '/../../packages/shared/dist/index.js'))
const friendshipId = 'fshp_' + randomUUID().slice(0, 8)
const parses = id => [
  OrderedConsentUpdate.safeParse({ ...f.update, friendshipId:id }).success,
  OrderedConsentReply.safeParse({ ...f.reply, offer:{ ...f.offer, friendshipId:id } }).success,
]
assert.deepEqual(parses(f.offer.friendshipId), [true,true])
assert.equal(OrderedConsentReply.safeParse({ ...f.reply, offer:{ ...f.offer, writer:f.update.writer } }).success,false)
assert.deepEqual(parses(friendshipId),[true,true])

