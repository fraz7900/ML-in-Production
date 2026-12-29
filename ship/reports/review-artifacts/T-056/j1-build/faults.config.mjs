// T-056 J1. ONE planted fault, named by FAULT, is put in while the source loads; no tracked file changes. Each text must
// stand exactly once, and a line LOADED proves that it was put in. OLD=1 runs the same fault against the tests of the
// join 0b5284e1f.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const GIVE = "/src/files/give.ts", TEST = "/src/files/give.test.ts", OFF = "/src/files-off.test.ts", APP = "/src/app.ts";
const before = (file) => execFileSync("git",
  ["show", `0b5284e1f4fff6eaf1a07cebd09f09872a13db17:projects/yaarian/services/backend${file}`], { encoding: "utf8" });

const CATCH = "      mine();\n      throw error;";
const DOWNLOAD = 'await rate.check(row.quota === "stranger" ? "filesStranger" : "filesFriend", account)';
const MID = 'throw new Error("planted: the test breaks here");';
const after = (file, text, added) => [file, text, `${text}\n${added}`];
const PROFILES = "  registerProfiles(app, services);\n";
const MADE = "      opened.push(config?.application_name);\n";

const FAULTS = {
  // 560
  firstSegment: [[GIVE, '{ "*": string })["*"]);', '{ "*": string })["*"].split("/")[0]);']],
  // 561, 570
  backLate: [[GIVE, CATCH, "      setTimeout(mine, 900);\n      throw error;"]],
  nobodyWaits: [[GIVE, 'server.acquire("server", over, deadline)', 'server.acquire("server", over, deadlineAfter(5))']], // a free place is taken; a full server is not waited for
  // 562, 573: the tests themselves break, or the server never gets full.
  midFull: [after(TEST, "expect(await status(ninth, id)).toBe(503);", MID)],
  midLeaver: [after(TEST, "const leaver = open(ninth, id);", MID)],
  midOlder: [after(TEST, "expect(held.asked, `round ${round}`).toBe(16);", MID)],
  neverFull: [[GIVE, "SERVER_PLACES = 16;", "SERVER_PLACES = 15;"]],
  // 571
  timerAfterLimit: [
    [GIVE, "row = await read(account, id.data);", `row = await read(account, id.data); if (row) ${DOWNLOAD};`],
    [GIVE, `    ${DOWNLOAD};\n    return reply`, "    return reply"]],
  // 572
  strangerOpen: [[GIVE, `    ${DOWNLOAD};\n`,
    `    ${DOWNLOAD}.catch((e: HttpError) => { if (e.status !== 503 || row.quota !== "stranger") throw e; });\n`]],
  // 574: a slow listener of the test's own, so the cut is on time and only the look at it is late.
  lateLook: [after(TEST, "await pause(); // the statement's time is not taken from the answer's",
    'server.once("close", () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1_700); });')],
  // 574, the other way: the cut itself is 1.7 s late, and the timer of the right length is still there.
  lateCut: [[GIVE, "setTimeout(() => request.raw.socket.destroy(),",
    "setTimeout(() => setTimeout(() => request.raw.socket.destroy(), 1_700),"]],
  // 600: one request of the app with V3 on never ends, and the test has 8 s.
  hang: [
    [APP, PROFILES, `${PROFILES}  if (config.CONSENT_V3_ENABLED) app.addHook("onRequest", async (req) => {
    if (req.url === "/v1/accounts" && req.headers["content-type"] === "image/heic") await new Promise(() => {});
  });\n`],
    [OFF, '  }, 60_000);\n\n  it("does not start with files on"', '  }, 8_000);\n\n  it("does not start with files on"']],
};

const name = process.env.FAULT;
if (!FAULTS[name]) throw new Error(`unknown fault ${name}`);
const old = process.env.OLD === "1";

export default {
  root,
  server: { fs: { strict: false } },
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "fault",
    enforce: "pre",
    transform(source, id) {
      const path = id.split("?")[0];
      const edits = FAULTS[name].filter(([file]) => path.endsWith(file));
      const swap = old ? [TEST, OFF].find((file) => path.endsWith(file)) : undefined;
      if (!edits.length && !swap) return;
      let text = swap ? before(swap) : source;
      for (const [file, from, to] of edits) {
        if (text.split(from).length !== 2) throw new Error(`fault ${name}: not exactly once in ${file}: ${from}`);
        text = text.replace(from, () => to);
      }
      process.stderr.write(`LOADED ${name} ${path.split("/").pop()}${swap ? " (tests of the join)" : ""}\n`);
      return { code: text, map: null };
    },
  }],
};
