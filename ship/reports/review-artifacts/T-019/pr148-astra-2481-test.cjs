// Run from repository root with node. Exercise the exact collector call with a fake child.
const { readFileSync } = require('node:fs');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const assert = require('node:assert/strict');
const source = readFileSync('projects/yaarian/services/backend/src/webhook-stack.test.ts','utf8');
const runner = source.match(/^const run = .*;$/m)[0];
const collector = source.slice(source.indexOf('async function containerSockets'),source.indexOf('return parseOwnedSockets(stdout);') + 'return parseOwnedSockets(stdout);'.length);
assert.match(collector, /await run\("docker", \["exec"/);
const fake = () => { throw Error("unexpected invocation") };
fake[promisify.custom] = (command, args) => {
  assert.equal(command, 'docker');
  assert.equal(args[0], 'exec');
  return promisify(execFile)("/bin/sh", ["-c", "echo \"$TEST_ERROR\" >&2; exit 1"],
    {env:{TEST_ERROR:'dial tcp 192.0.2.17:2376: connect: connection refused'}});
};
const collect = Function('promisify','execFile',runner+'\n'+collector.replace('container: string','container').replace(/: Promise<OwnedSocket\[\]>/,'')+'}\nreturn containerSockets;')(promisify,fake);
assert.rejects(collect('synthetic'), error => {
  assert.doesNotMatch(error.message, /192\.0\.2\.17/);
  return true;
});
