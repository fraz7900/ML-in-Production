// From projects/yaarian under the review lock. No Docker, network or real messages.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";

const source = readFileSync("scripts/try-server-logs.ts", "utf8");
const start = source.indexOf("type Held =");
const end = source.indexOf("async function redisStopped", start);
assert(start > 0 && end > start);
const body = stripTypeScriptTypes(source.slice(start, end));
function load(stubs) {
  return new Function(...Object.keys(stubs), body + "\nreturn { cancelled, held, cutShort, signalled };")(...Object.values(stubs));
}

test("1170: only successful Docker signal evidence counts", async () => {
  for (const [code, out, expected] of [[1, " container kill ", false], [1, "error", false],
    [0, "", false], [0, "warning", false], [0, "timestamp container kill test-id", true]]) {
    const { signalled } = load({ exec: async (command, args) => {
      assert.equal(command, "docker");
      assert.deepEqual(args.slice(0,4), ["events","--since","100","--until"]);
      assert.deepEqual(args.slice(5), ["--filter","container=test-id","--filter","event=kill"]);
      return { code, out };
    }});
    assert.equal(await signalled("test-id", "100"), expected);
  }
});

function fixture({ dropCode = 0 } = {}) {
  let clock = 100000;
  let dropped = false;
  const response = Promise.withResolvers();
  const api = load({
    ROLE: "test", sleep: async () => {}, text: () => "synthetic", say: () => response.promise,
    Date: { now: () => clock },
    psql: async (user, sql) => {
      assert.equal(user, "admin");
      if (sql.includes("CREATE TRIGGER") || sql.includes("LOCK TABLE")) return {code:0, out:""};
      if (sql.includes("SELECT pid")) return {code:0, out:"42"};
      if (sql.includes("pg_cancel_backend(42)")) {
        response.resolve({status:500});
        return {code:0, out:"t"};
      }
      assert(sql.startsWith("DROP TRIGGER"));
      dropped = true;
      return {code:dropCode, out:dropCode ? "command failed" : ""};
    },
  });
  return { ...api, response, dropped: () => dropped, advance: ms => { clock += ms; } };
}

test("980,1072: send-relative cutoff and command result", async () => {
  for (const [elapsed, did, expected] of [[200,true,true], [9999,true,true], [10000,true,false],
    [12000,true,false], [200,false,false]]) {
    const f = fixture();
    const waiting = await f.held({});
    const result = await f.cutShort(waiting, async () => {
      f.advance(elapsed);
      f.response.resolve({status:500});
      await waiting.reply;
      f.advance(6000);
      return did;
    });
    assert.equal(result.under, expected);
    assert.equal((await f.cutShort(waiting, async () => true)).under, false);
  }
});

test("a failed DROP should fail the cancellation check", async () => {
  for (const dropCode of [0, 1]) {
    const f = fixture({dropCode});
    const [ok, detail] = await f.cancelled({}).catch(() => [false, "rejected"]);
    assert(f.dropped());
    assert.equal(ok, dropCode === 0, "DROP exit " + dropCode + " returned " + ok + " " + detail);
  }
});

test("a slower CREATE should finish before sending the message", async () => {
  // Deterministic timeline: docker exec needs 1.2 s, HTTP reaches the INSERT in 10 ms.
  // The observer reports a waiting INSERT only if the trigger existed at insert time.
  let ms = 0;
  let insertedAt;
  let ready = false;
  let waiting = false;
  const create = Promise.withResolvers();
  const response = Promise.withResolvers();
  function advance(delta) {
    ms += delta;
    if (ms >= 1200 && !ready) {
      ready = true;
      create.resolve({code:0, out:"CREATE FUNCTION\nCREATE TRIGGER"});
    }
  }
  const { cancelled } = load({
    ROLE: "test", text: () => "synthetic", Date: { now: () => ms },
    sleep: async delay => advance(delay),
    say: () => {
      advance(10);
      insertedAt = ms;
      waiting = ready;
      if (!waiting) response.resolve({status:201});
      return response.promise;
    },
    psql: async (user, sql) => {
      if (sql.includes("CREATE TRIGGER")) {
        // If the caller awaits setup, allow the simulated clock to run to completion.
        setImmediate(() => advance(Math.max(0, 1200 - ms)));
        return create.promise;
      }
      advance(100);
      if (sql.includes("SELECT pid")) return {code:0, out:waiting ? "42" : ""};
      if (sql.includes("pg_cancel_backend")) {
        response.resolve({status:500});
        return {code:0, out:"t"};
      }
      return {code:0, out:""};
    },
  });
  const [ok, detail] = await cancelled({}).catch(error => [false, error.message]);
  assert.equal(ok, true, "INSERT at " + insertedAt + " ms, trigger at 1200 ms: " + detail);
});
