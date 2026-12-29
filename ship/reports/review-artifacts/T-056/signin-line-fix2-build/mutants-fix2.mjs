// T-056 fix pass 1: put one fault at a time into the code, run the tests, put the code back. Run from services/backend.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const LINE = "src/auth/sign-in-line.ts", ADMIT = "src/admission.ts", ROUTES = "src/auth/routes.ts";
const BARRED = "src/auth/barred.ts", LOOKUP = "src/auth/session-lookup.ts", APP = "src/app.ts";
const lineTests = ["src/auth/sign-in-line.test.ts", "src/auth/session-gone.test.ts"];
const endTests = ["src/auth/session-gone.test.ts"];
const NEXT = "const next = back && (!front || this.#inFront >= this.numbers.turns) ? back : front;";
const OVERDUE = "if (performance.now() >= end) { expire(); return false; }";
const PASSED = "scope.line.run(keyHash, scope.signal, deadline,";

const REFUSED = 'if (!session || session.status === "closed" || isBarred(session)) line?.forget(tokenHash);';

const sets = {
  fix: [lineTests, {
    "730: the back never served in between": [[LINE, NEXT, "const next = front ?? back;"]],
    "730: the back served first every time": [[LINE, NEXT, "const next = back ?? front;"]],
    "730: count not started again after a place to the back": [[LINE, "if (next === back) this.#inFront = 0;", "if (next === back) void 0;"]],
    "730: count not started again when nobody waits at the back": [[LINE, "if (!this.#back.size) this.#inFront = 0;", ""]],
    "740: an overdue waiter is served": [[LINE, OVERDUE, ""]],
    "740: the place is lost when all waiters are overdue": [[LINE, OVERDUE,
      "if (performance.now() >= end) { this.#running.add(own); expire(); return false; }"]],
    "741: the second look does not forget": [[BARRED, "line?.forget(tokenHash);", "void line;"]],
    "741: the second look forgets on 503 too": [[BARRED,
      'if (!session || session.status === "closed" || isBarred(session)) line', "line"]],
    "742: an older answer brings priority back": [[LINE, "else if (!own.stale) this.#remember", "else this.#remember"]],
    "742: a refusal of one key stops another": [[LINE, "if (lookup.keyHash === keyHash) lookup.stale", "lookup.stale"]],
    "732a: the signal is not handed over": [[ADMIT, PASSED, "scope.line.run(keyHash, new AbortController().signal, deadline,"]],
    "732b: the deadline is not handed over": [[ADMIT, PASSED, "scope.line.run(keyHash, scope.signal, undefined,"]],
    "732c: running emptied when nobody waits": [[LINE, "if (!next) return;", "if (!next) { this.#running.clear(); return; }"]],
    "732d: the timer is left": [[LINE, "clearTimeout(timer);\n", "void 0;\n"]],
    "732e: the listener is left": [[LINE, 'signal.removeEventListener("abort", gone);', ""]],
    "744: the fiftieth phone never waits": [[LINE, "queue.add(waiter);",
      "if (queue.size === 48) { clearTimeout(timer); reject(full()); return; }\n      queue.add(waiter);"]],
  }],
  new: [lineTests, {
    "740: the clock is read twice": [[LINE, "end = Math.min(deadline?.expiresAt ?? Infinity, now + waitMs);",
      "end = performance.now() + Math.min(deadline ? deadline.expiresAt - now : Infinity, waitMs);"]],
    "800: the handover ignores the own deadline": [[LINE, "Math.min(deadline?.expiresAt ?? Infinity, now + waitMs)", "now + waitMs"]],
    "800: the handover always says the pool word": [[LINE, OVERDUE, "if (performance.now() >= end) { done(); reject(full()); return false; }"]],
    "800: an overdue waiter counts as a turn": [[LINE, "if (!next.go()) continue;", "if (!next.go()) { if (next === front) ++this.#inFront; continue; }"]],
    "800: a refusal marks only the first running lookup": [[LINE, "if (lookup.keyHash === keyHash) lookup.stale = true;",
      "if (lookup.keyHash === keyHash) { lookup.stale = true; break; }"]],
    "801: not forgotten at closed": [[BARRED, REFUSED, "if (!session || isBarred(session)) line?.forget(tokenHash);"]],
    "801: not forgotten at banned": [[BARRED, REFUSED,
      "if (!session || session.status !== \"active\" && session.status !== \"banned\") line?.forget(tokenHash);"]],
    "801: forgotten when the second look cannot read": [[BARRED, "  } catch {\n", "  } catch {\n    line?.forget(tokenHash);\n"]],
    "number: 7 in front": [[LINE, "turns: 8,", "turns: 7,"]],
    "number: 9 in front": [[LINE, "turns: 8,", "turns: 9,"]],
  }],
  old: [lineTests, {
    "no cap": [[LINE, "queue.size < size && ", "size > 0 && "]],
    "no limit per key at the back": [[LINE, ": room(this.#back, back) ? this.#back", ": this.#back.size < back ? this.#back"]],
    "priority kept after a 403": [[LINE, "error.status < 500", "error.status === 401"]],
    "priority kept for a suspended person on an open route": [[LINE,
      'if (session.status !== "active") this.forget(keyHash);', 'if (session.status !== "active") void 0;']],
    "database skipped for a known key": [[LINE, "const session = await lookup();",
      "const seen = ((globalThis as any).seen ??= new Map()); const session = this.#known.has(keyHash) ? await new Promise<any>((r) => setImmediate(() => r(seen.get(keyHash)))) : await lookup(); seen.set(keyHash, session);"]],
    "place not given back after an error": [
      [LINE, "    } finally {\n      this.#leave(own);\n    }", "    }"],
      [LINE, "      return session;", "      this.#leave(own);\n      return session;"]],
    "running places are all the connections": [[ADMIT, "(pools.preAuth.options.max ?? 1) - 1", "(pools.preAuth.options.max ?? 1)"]],
  }],
  end: [endTests, {
    "690: no rule for end": [[APP, "if (socket.bytesWritten === written) socket.destroy();", "void written;"]],
    "745: the socket is destroyed at every end": [[APP, "if (socket.bytesWritten === written) socket.destroy();", "void written; socket.destroy();"]],
    "691a: no signal on a route with a deadline": [[ROUTES, "deadline, signal);", "deadline, deadline ? undefined : signal);"]],
    "691b: no signal for whileSuspended": [[ROUTES, "deadline, signal);", "deadline, whileSuspended ? undefined : signal);"]],
    "691c: a gone phone ends as 401": [[LOOKUP, "    client.release();\n    throw budgetExpired();",
      "    client.release();\n    if (signal?.aborted) return undefined;\n    throw budgetExpired();"]],
    "691d: the aborted signal of a finished request is handed on": [[ADMIT, "return lookup(db);",
      "return lookup(db, scope?.signal);"]],
    "701: with a deadline the signal is not looked at": [[LOOKUP, "afterConnect < 1 || signal?.aborted",
      "afterConnect < 1 || (!deadline && signal?.aborted)"]],
  }],
};

const [tests, mutants] = sets[process.argv[2]];
for (const [name, edits] of Object.entries(mutants)) {
  const before = new Map(edits.map(([file]) => [file, readFileSync(file, "utf8")]));
  try {
    for (const [file, from, to] of edits) {
      const text = readFileSync(file, "utf8");
      if (text.split(from).length !== 2) throw new Error(`${name}: the text to change is not found exactly once in ${file}`);
      writeFileSync(file, text.replace(from, () => to));
    }
    const run = spawnSync("../../node_modules/.bin/vitest",
      ["run", "--maxWorkers", "2", "--testTimeout", "6000", "--reporter=verbose", "--dir", "src", ...tests],
      { encoding: "utf8", timeout: 240_000, env: process.env });
    const lines = `${run.stdout}${run.stderr}`.split("\n").filter((line) => /^\s+×|^\s+Tests\s/.test(line));
    console.log(`\n## ${name} (exit ${run.status})\n${lines.join("\n")}`);
  } finally {
    for (const [file, text] of before) writeFileSync(file, text);
  }
}
