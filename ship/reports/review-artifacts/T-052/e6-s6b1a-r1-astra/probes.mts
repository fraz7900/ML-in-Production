import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
process.env.DEPLOY_ENV='test'
const before=readFileSync(new URL('cost.log',import.meta.url),'utf8')
assert.ok(before.includes('deploy_env_required') && !before.includes('current_database'))
assert.equal(readFileSync(new URL('probes.log',import.meta.url),'utf8').trim(),'502 tied requests, pagination, wrap, missing, targeted, default OK')
await import('./cost.mts')
await import('./live.mts')
