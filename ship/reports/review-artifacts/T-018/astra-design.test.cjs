// node /path/to/astra-design.test.cjs from archived 1dc3f57 apps/mobile.
// Executable counterexamples to the written rules only. Phase 2 does not exist.
// Each assertion after the quotation checks the task invariant against a literal trace.
const test = require('node:test')
const assert = require('node:assert/strict')
const doc = require('node:fs').readFileSync('docs/client-sync.md','utf8').replace(/\s+/g,' ')
const rule = text => assert.ok(doc.includes(text), 'check model against updated text: '+text)
test('A2 still needs a successful read after the disable PUT', () => {
  rule('or by a successful reply to a NEWER absolute-set write')
  const attempts = ['enable lost', 'verification GET failed', 'disable PUT succeeded']
  const resolvedUnderSection5 = attempts.includes('disable PUT succeeded')
  assert.equal(resolvedUnderSection5, attempts.includes('verification GET succeeded'))
})
test('A3h GET starts during PUT and returns after confirmation', () => {
  rule('if a mutation with a greater stamp has settled since the read started')
  const put = 1
  const read = { stamp: 2, captured: false } // GET sees OFF before PUT commits
  let confirmed = { stamp: put, value: true } // PUT commits ON, response delivered
  const inFlight = false
  const laterMutationSettled = put > read.stamp
  if (read.stamp > confirmed.stamp && !inFlight && !laterMutationSettled)
    confirmed = {stamp:read.stamp, value:read.captured}
  assert.equal(confirmed.value, true, 'GET replaced newer confirmation')
})
test('independent pending settings fields survive one busy writer', () => {
  rule('New intents only replace `desired`')
  rule('each intent is a FIELD patch')
  const afterInFlightPut = {receiveCalls:true, quietHours:'Q1'}
  let desired = {receiveCalls:false} // user turns calls off during quiet save
  desired = {quietHours:'Q2'} // user adjusts window before Q1 completes
  const serverAfterFreshGetAndPut = {...afterInFlightPut,...desired}
  assert.deepEqual(serverAfterFreshGetAndPut, {receiveCalls:false, quietHours:'Q2'})
})
test('two serialized writes and parallel cleanup cannot promise A6b ordering', () => {
  rule('At most one mutation in flight per resource')
  rule('Storage cleanup starts at once and is NOT delayed by the drain')
  const cleanupDoneMs = 1, enableCompletesMs = 100 // both well within 5s
  const earliestDisableSendMs = enableCompletesMs
  assert.ok(earliestDisableSendMs < cleanupDoneMs, 'A6b test requires disable before erase')
})
test('same-text message from another session cannot prove delivery', () => {
  rule('a new message `from` me with the same text')
  const before = []
  const postedHere = false // local attempt lost before server
  const after = [{id:'B1',from:'me',text:'hello'}] // second session sent it
  const inferred = after.some(m => m.from==='me' && m.text==='hello' && !before.includes(m.id))
  assert.equal(inferred,postedHere)
})
