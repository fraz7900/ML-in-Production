// T-056 A8 repair 2: ONE fault, named by A8_FAULT, put into the source while it loads. Nothing on disk changes.
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const mode = process.env.A8_FAULT;
const APP = "/backend/src/app.ts", STORE = "/backend/src/files/store.ts";
const AT = "  registerAuth(app, services);\n";
// Only in the app with consent V3 on.
const v3 = (code) => [[APP, AT, `${AT}  if (config.CONSENT_V3_ENABLED) { ${code} }\n`]];
const START = `app.addHook("onReady", async () => { throw new Error("V3 start"); });`;
const END = `const end = readyPool.end.bind(readyPool); readyPool.end = async () => { await end(); throw new Error("V3 end"); };`;

const FAULTS = {
  none: [],
  v3_close_rejects: v3(END),
  v3_build_throws: v3(`throw new Error("V3 build");`),
  v3_start_and_close_reject: v3(`${START} ${END}`),
  other_prefix: [[STORE, `newOpaqueId("fil")`, `newOpaqueId("msg")`]],
  // One type is answered 200 while a second one of the same route is slow; the close says how many still run.
  one_wrong_one_slow: v3(`let running = 0;
    app.addHook("onSend", async (req, reply, body) => {
      if (req.url === "/v1/accounts" && req.headers["content-type"] === "image/heic") {
        running++; await new Promise((done) => setTimeout(done, 500)); running--;
      }
      if (req.url === "/v1/accounts" && req.headers["content-type"] === "image/webp") reply.code(200);
      return body;
    });
    app.addHook("onClose", async () => { process.stderr.write("CLOSING, requests still running: " + running + "\\n"); });`),
};

if (!FAULTS[mode]) throw Error(`unknown fault ${mode}`);
export default {
  root,
  server: { fs: { strict: false } },
  test: { testTimeout: 30_000, hookTimeout: 40_000 },
  plugins: [{
    name: "a8-faults",
    enforce: "pre",
    transform(source, id) {
      const edits = FAULTS[mode].filter(([file]) => id.endsWith(file));
      if (!edits.length) return;
      let text = source;
      for (const [file, before, after] of edits) {
        const found = text.split(before).length - 1;
        if (found !== 1) throw Error(`source drift for ${mode} in ${file}: ${found} x ${before}`);
        text = text.replace(before, () => after);
      }
      process.stderr.write(`LOADED ${mode} ${id.split("/").pop()}\n`);
      return text;
    },
  }],
};
