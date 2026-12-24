// F-T-047-401. Run with Node 24 from the 873baf8d worktree root.
// Replay the actual offer round with a visible waiter, 200 and a decoded expiry.
// Isolate the 608f522d hold duration, keeping every other check at head.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const src = resolve('projects/yaarian/services/backend/src')
const { holdWait } = await import(src + '/pr139-lock-wait.ts')
const { judgedRounds, watchStandstill } = await import(src + '/judged-rounds.ts')
const test = readFileSync(src + '/consent-v3-routes.test.ts', 'utf8')
const start = test.indexOf('judgedRounds(async', test.indexOf('seals the offer expiry'))
const body = test.slice(start, test.indexOf('}));', start) + 2)
assert(body.includes('holdWait(holder, 700,'))
async function replay(ms, ttl) {
  let release, ingress, elapsed
  const unlocked = new Promise(resolve => { release = resolve })
  const holder = {
    async query(sql) {
      if (sql === 'COMMIT') {
        elapsed = Date.now() - ingress
        release()
      }
      return { rows: [{ms: 0}] }
    },
    release() {}
  }
  const context = {
    judgedRounds, watchStandstill, holdWait,
    friends: async () => ({a: {}}), suite: {pool: {connect: async () => holder}},
    ownerRow: () => async () => {}, randomUUID: () => 'writer',
    async put() {
      ingress = Date.now()
      await unlocked
      return {statusCode: 200, offer: {receipt: {expiresAt: ingress + ttl}}}
    },
    reply: r => r, openReceipt: receipt => receipt,
    expect: x => ({
      toContain: y => assert(x.includes(y)), toBe: y => assert.equal(x,y),
      toBeGreaterThanOrEqual: y => assert(x >= y),
      toBeLessThan: y => assert(x < y, 'expiry upper bound')
    })
  }
  const round = body.replace('holdWait(holder, 700,', 'holdWait(holder, ' + ms + ',')
    .replace(')!.expiresAt', ').expiresAt')
  const run = Function(...Object.keys(context), 'return ' + round)
  const result = await run(...Object.values(context)).then(() => 'pass', e => e.message)
  console.log({ms, ttl, elapsed, result})
  assert.equal(result, ms === 100 && ttl === 60500 ? 'expiry upper bound' : 'pass')
}
for (const ms of [100, 700]) for (const ttl of [60000, 60500]) await replay(ms, ttl)
