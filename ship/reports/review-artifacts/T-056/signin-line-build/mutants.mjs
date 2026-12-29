// T-056: put one fault at a time into the code, run the tests, put the code back. Run from services/backend.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const LINE = "src/auth/sign-in-line.ts", ADMIT = "src/admission.ts", ROUTES = "src/auth/routes.ts";
const LOOKUP = "src/auth/session-lookup.ts", APP = "src/app.ts";
const lineTests = ["src/auth/sign-in-line.test.ts", "src/auth/session-gone.test.ts"];
const endTests = ["src/auth/session-gone.test.ts"];

const sets = {
  line: [lineTests, {
    "back first": [[LINE, "this.#front.values().next().value ?? this.#back.values().next().value",
      "this.#back.values().next().value ?? this.#front.values().next().value"]],
    "no cap": [[LINE, "queue.size < size && ", "size > 0 && "]],
    "no limit per key at the back": [[LINE, ": room(this.#back, back) ? this.#back", ": this.#back.size < back ? this.#back"]],
    "priority kept after a 403": [[LINE, "error.status < 500", "error.status === 401"]],
    "priority kept for a suspended person on an open route": [[LINE, "      else this.#forget(keyHash);\n", ""]],
    "database skipped for a known key": [[LINE, "const session = await lookup();",
      "const seen = ((globalThis as any).seen ??= new Map()); const session = this.#known.has(keyHash) ? seen.get(keyHash) : await lookup(); seen.set(keyHash, session);"]],
    "place not given back after an error": [
      [LINE, "    } finally {\n      this.#leave();\n    }", "    }"],
      [LINE, "      return session;", "      this.#leave();\n      return session;"]],
    "running places are all the connections": [[ADMIT, "(pools.preAuth.options.max ?? 1) - 1", "(pools.preAuth.options.max ?? 1)"]],
  }],
  end: [endTests, {
    "690: no rule for end": [[APP, "if (socket.bytesWritten === written) socket.destroy();", "void written;"]],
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
