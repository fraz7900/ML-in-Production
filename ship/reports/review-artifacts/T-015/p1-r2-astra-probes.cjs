// Run from the review root as for p1-astra-probes.cjs. Adapt its synthetic
// failed-upgrade harness to compare the proposed policy with guard removal.
// This is a review model, not the forthcoming mobile implementation.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const raw = fs.readFileSync(path.join(__dirname,'p1-astra-probes.cjs'),'utf8');
const probe = raw.slice(raw.indexOf('async function signaling'), raw.indexOf('(async()=>{await server'))
  .replace('signaling()', 'signaling(guarded)')
  .replace('global.WebSocket=', 'let allowed=0, blocked=0; global.WebSocket=')
  .replace('constructor(){super();', `constructor(url){super();
    const target = new URL(url);
    assert.equal(target.protocol,'wss:');
    assert.equal(target.searchParams.get('access_token'),'dummy');
    allowed++;`)
  .replace('const lk=deps', `const next=global.fetch;
  if(guarded) global.fetch=async input=>{
    const url = new URL(input instanceof Request ? input.url : input);
    if(url.searchParams.has('access_token') || /\\/(validate|regions)$/.test(url.pathname)){
      blocked++; throw new Error('refused');
    }
    return next(input);
  };
  const lk=deps`)
  .replace('assert(observed);', `assert.equal(allowed,1);
  assert.equal(observed,!guarded);
  assert.equal(blocked,Number(guarded));
  console.log('106 guarded=%s WSS=%d validation refused=%d underlying token fetch=%s',guarded,allowed,blocked,observed);
  return;`);
const deps = require('node:module').createRequire(path.resolve(process.env.T015_DEPS,'node_modules/probe.cjs'));
const run = new Function('assert','deps',probe+';return signaling')(assert,deps);
run(true).then(()=>run(false)).then(()=>process.exit(0)).catch(e=>{console.error(e.name,e.code);process.exit(1)});
