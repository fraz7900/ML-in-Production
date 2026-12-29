// T-056 J2. ONE planted fault, named by FAULT, is put in while the source loads; no tracked file changes. Each text must
// stand exactly once, and a line LOADED proves that it was put in. OLD=1 runs the same fault against the tests of the
// merge commit 2c5b8e045.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const TAKE = "/src/files/take.test.ts", RECEIVE_TEST = "/src/files/receive.test.ts";
const GIVE = "/src/files/give.ts", RECEIVE = "/src/files/receive.ts", STORE = "/src/files/store.ts";
const before = (file) => execFileSync("git",
  ["show", `2c5b8e045a91d97537a86edc3a214f47d9495443:projects/yaarian/services/backend${file}`], { encoding: "utf8" });

const FAULTS = {
  // 471: the check reads app.ts from the disk, so the import of the store is put into what it reads.
  storeInApp: [[TAKE, 'ts.preProcessFile(readFileSync(join(src, file), "utf8")',
    'ts.preProcessFile((file === "app.ts" ? \'import "./files/store.js";\\n\' : "") + readFileSync(join(src, file), "utf8")']],
  // 640: the repair taken back.
  bareWarn: [[RECEIVE, 'say(warn, "files_full");', 'warn("files_full");']],
  // 641
  otherKindName: [[GIVE, "return `WHEN '${name}' THEN (${rule})`;", "return `WHEN 'x${name}' THEN (${rule})`;"]],
  cutByOne: [[STORE, "[id, bytes]);", "[id, bytes.subarray(1)]);"]],
  // The same, with the recorded size cut too, so that the database takes it.
  cutByOneSized: [[STORE, "[id, bytes]);", "[id, bytes.subarray(1)]);"],
    [STORE, "key, digest, bytes.length]);", "key, digest, bytes.length - 1]);"]],
};

const name = process.env.FAULT;
if (!FAULTS[name]) throw new Error(`unknown fault ${name}`);
const old = process.env.OLD === "1";

export default {
  root,
  server: { fs: { strict: false } },
  test: { testTimeout: 15_000, hookTimeout: 40_000 },
  plugins: [{
    name: "fault",
    enforce: "pre",
    transform(source, id) {
      const path = id.split("?")[0];
      const edits = FAULTS[name].filter(([file]) => path.endsWith(file));
      const swap = old ? [TAKE, RECEIVE_TEST].find((file) => path.endsWith(file)) : undefined;
      if (!edits.length && !swap) return;
      let text = swap ? before(swap) : source;
      for (const [file, from, to] of edits) {
        if (text.split(from).length !== 2) throw new Error(`fault ${name}: not exactly once in ${file}: ${from}`);
        text = text.replace(from, () => to);
      }
      process.stderr.write(`LOADED ${name} ${path.split("/").pop()}${swap ? " (tests of the merge)" : ""}\n`);
      return { code: text, map: null };
    },
  }],
};
