// Records every replace on a long source text that a scan test makes: does the pattern hit, how often, and where.
import { appendFileSync } from "node:fs";
import { expect } from "vitest";

const LONG = 1200;
for (const method of ["replace", "replaceAll"]) {
  const plain = String.prototype[method];
  Object.defineProperty(String.prototype, method, { configurable: true, writable: true, value: function (from, to) {
    const result = plain.call(this, from, to);
    const text = String(this);
    if (text.length < LONG) return result;
    const frames = new Error().stack.split("\n").slice(2, 3).join("");
    const site = /src\/([^/]*\.test\.ts)[^:]*:(\d+)/.exec(frames);
    if (!site) return result;
    const at = typeof from === "string" ? text.indexOf(from) : text.search(from);
    const hits = typeof from === "string" ? text.split(from).length - 1 : -1;
    const head = at < 0 ? "" : text.slice(0, at);
    const owners = [...head.matchAll(/^(?:export )?(?:async )?function (\w+)|^ {2}app\.\w+\("([^"]+)"|^const (\w+) =/gm)];
    const owner = owners.length ? owners.at(-1)[0].slice(0, 70) : "";
    appendFileSync(process.env.SPY_OUT, `${JSON.stringify({ site: site[1], line: Number(site[2]), test: expect.getState().currentTestName ?? "(collect)",
      from: String(from).slice(0, 110), at: at < 0 ? "NO HIT" : "hit", hits, owner, same: result === text })}\n`);
    return result;
  } });
}
