// The try-out's `send2` and its check of the large header, taken as text from a commit, so that what runs is what is written.
import { spawnSync } from "node:child_process";
import { stripTypeScriptTypes } from "node:module";

export const VERSIONS = {
  "61ede16aa": "61ede16aaebfd54c7909e9c1c617d9d6b509157d",
  "bbbeae36c": "bbbeae36cc975ed6247e65b637e87928dedc0957",
  "head     ": "c4051ccd30d3daf3db9afa534b2b843998bea5ca",
};
const cut = (text, from, to) => {
  const [start, stop] = [text.indexOf(from), text.indexOf(to)];
  if (start < 0 || stop < start) throw new Error(`not found: ${from}`);
  return text.slice(start, stop);
};
const sourceAt = (commit) => {
  const got = spawnSync("git", ["show", `${commit}:projects/yaarian/scripts/try-front-door.ts`], { encoding: "utf8" });
  if (got.status !== 0) throw new Error(got.stderr);
  return got.stdout;
};
export const send2At = (commit, http2Connect, secure, HOST) => new Function("http2Connect", "secure", "HOST",
  `${stripTypeScriptTypes(cut(sourceAt(commit), "const send2 =", "// Writes `first`"))}\nreturn send2;`)(http2Connect, secure, HOST);
// The whole check "request headers over HTTP/2" with the `send2` and `seen` given. Gives [ok, what it says].
export const limitCheckAt = (commit, send2, seen) => {
  const body = stripTypeScriptTypes(`async function limit() {${cut(sourceAt(commit), 'await check("request headers over HTTP/2',
    'await check("a body over')}}`);
  return new Function("send2", "seen", "check", `${body}\nreturn limit();`)(send2, seen, async (_, run) => { seen.result = await run(); })
    .then(() => seen.result);
};
