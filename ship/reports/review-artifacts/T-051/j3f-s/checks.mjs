// From projects/yaarian/services/backend run node --import tsx --input-type=module < /path/to/checks.mjs
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runSmallCleanOnce} from './src/auth/small-clean.ts';
import {s0Violations} from './src/lock-sites.ts';
import {readFileSync} from 'node:fs';

test('a synchronous failure to acquire a client stops the pass', async () => {
  let calls = 0;
  const notices = [];
  await runSmallCleanOnce({connect() { calls++; throw Error('checkout failed'); }}, code => notices.push(code));
  assert.equal(calls, 1);
  assert.deepEqual(notices, ['small_clean_failed']);
});

const violations = (file, source) => s0Violations(new Map([[file,source]])).filter(v=>v.rule.includes('account_erasures'));
test('an update outside the cleaner with ONLY must be refused', () => {
  assert.ok(violations('friends.ts', 'await db.query("UPDATE ONLY account_erasures SET sign_in_hash=NULL, sign_in_kept_until=NULL");').length);
});
test('a different statement cannot supply the lock', () => {
  const file = 'auth/small-clean.ts';
  const original = readFileSync('src/'+file,'utf8');
  assert.equal(violations(file,original).length,0);
  const another = original.replace('return updated.rowCount','await db.query("UPDATE account_erasures SET sign_in_hash=NULL, sign_in_kept_until=NULL"); return updated.rowCount');
  assert.ok(violations(file,another).length);
});
