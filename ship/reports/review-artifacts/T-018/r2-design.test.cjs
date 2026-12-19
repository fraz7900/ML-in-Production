// Run with node /path/to/r2-design.test.cjs in archived ef70df6 apps/mobile.
// These model the written transitions, not a Phase 2 implementation. Guard against spec drift.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const doc = fs.readFileSync('docs/client-sync.md','utf8').replace(/\s+/g,' ')
const rule = quote => assert.ok(doc.includes(quote),quote)
const m4 = fs.readFileSync('__tests__/consentSync.test.ts','utf8')
function readCase(useStamp) {
  rule('increases when a mutation starts and when it settles')
  rule('nothing was in flight at its start and `epoch` is unchanged at its end')
  let epoch=0, writing=false, stamp=0, applied=0, confirmed=null
  function start(value) { return {value, epoch, writing, stamp:++stamp} }
  function finish(r) {
    if (!r.writing && r.epoch===epoch && (!useStamp || r.stamp>applied)) {
      confirmed=r.value
      applied=r.stamp
    }
  }
  // Initial load captures non-mutual. Friend enables. Socket first open runs one refresh.
  const initial=start(false), refresh=start(true)
  finish(refresh)
  assert.equal(confirmed,true)
  finish(initial)
  assert.equal(confirmed,true,'initial GET overwrote a newer mutual confirmation')
}
test('1dc3f57 lines 44-54 control: confirmedStamp orders two GETs',()=>readCase(true))
test('F12 ef70df6: same schedule using only mutation epoch',()=>readCase(false))
function flip(initial, first, last, defer) {
  rule('When not uncertain, an entry equal to `confirmed` is retired without a request.')
  rule('only the entries whose `gen` equals the one sent')
  let confirmed=initial, uncertain=false, inFlight=null, desired=null, gen=0
  const puts=[]
  function retireEqual() {
    if (!uncertain && desired && desired.value===confirmed && (!defer || !inFlight)) desired=null
  }
  function pump() {
    if(inFlight || !desired) return
    inFlight=desired
    puts.push(inFlight.value)
  }
  function intend(value) { desired={value,gen:++gen}; retireEqual(); pump() }
  intend(first)
  intend(last)
  // Unsubscribe only. Confirm first request.
  confirmed=inFlight.value
  if(desired?.gen===inFlight.gen) desired=null
  inFlight=null
  retireEqual()
  pump()
  assert.deepEqual(puts,[first,last])
}
test('F13 A1: rule 5 applied on intent loses OFF',()=>flip(false,true,false,false))
test('F13 A4b variant: rule 5 loses explicit null while Q1 is in flight',()=>flip(null,'Q1',null,false))
test('control: retire equal values only at idle dispatch',()=>{
  flip(false,true,false,true)
  flip(null,'Q1',null,true)
})
test('F14 M4 requires event-only state before a GET can confirm it',()=>{
  rule('a live event is never written into `confirmed`')
  rule('Keep green, unchanged in meaning')
  assert.match(m4,/expect\(t.sync.getSnapshot\(\).server\).toEqual\(state\(true, true\)\); \/\/ not replaced by the reply/)
  // consentSync.test.ts:107-118. No source of mutual:true except the hint before line 116.
  const initial={mine:false,mutual:false}, hint={mine:true,mutual:true}, put={mine:true,mutual:false}
  const allowedBeforeGet=[initial,put]
  assert.ok(allowedBeforeGet.some(x=>x.mine===hint.mine && x.mutual===hint.mutual),'M4 line 114 requires the unverified event')
})
