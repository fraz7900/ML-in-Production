// In services/backend run node --input-type=module < this-file
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const source=readFileSync('src/rooms/join-check.ts','utf8')
assert.doesNotMatch(source,/exclusive scope is T-019\.1g/)
assert.match(source,/in both scopes:[^]*dedicated LiveKit and orphan rooms are not cleaned up[^]*post-M1/)
console.log('M1 scope comment passed')
