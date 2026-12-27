import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const { PROBE_STALL, PROBE_LIMIT } = process.env;
const request = 'client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);';
const wait = 'await waitForAcceptance(app);';
const pause = 'await pause(500);';

function replace(source, before, after) {
  const parts = source.split(before);
  if (parts.length !== 2) throw new Error("Expected exactly one probe target: " + before);
  return parts.join(after);
}

const stall = [
  'const startStall = performance.now();',
  'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);',
  'console.error("STALLED", ' + JSON.stringify(PROBE_STALL) + ', performance.now() - startStall);',
].join("\n");

export default {
  cacheDir: fileURLToPath(new URL("./vite-cache", import.meta.url)),
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "small-bundle-timeout-probe",
    enforce: "pre",
    transform(source, id) {
      if (id.endsWith("/src/upgrade.test.ts")) {
        const hash = createHash("sha256").update(source).digest("hex");
        if (PROBE_STALL === "gap") {
          source = replace(source, request, 'app.server.once("connection", () => {' + stall + '});\n' + request);
        } else if (PROBE_STALL === "preaccept") {
          source = replace(source, request + "\n    " + wait, [
            request,
            'const acceptance = waitForAcceptance(app);',
            'if (acceptedConnections.get(app) !== 0) throw new Error("Already accepted before preaccept stall");',
            stall,
            'await acceptance;',
          ].join("\n"));
        } else if (PROBE_STALL === "after-pause") {
          source = replace(source, request, 'const delayed = client(await startServer(app, 0), "", false);');
          source = replace(source, wait + "\n    " + pause, [
            wait,
            pause,
            'console.error("PAUSE ENDED");',
            'app.server.once("upgrade", () => console.error("DELAYED UPGRADE SEEN"));',
            stall,
            'delayed.socket.write(upgradeRequest("/v1/test-stuck"));',
          ].join("\n"));
        } else if (["0", "200", "450"].includes(PROBE_STALL)) {
          source = replace(source, wait + "\n    " + pause,
            wait + '\nsetTimeout(() => {' + stall + '}, ' + Number(PROBE_STALL) + ');\n' + pause);
        }
        source = replace(source, 'expect(performance.now() - armedAt).toBeGreaterThan',
          'console.error("ELAPSED FROM ARMING", performance.now() - armedAt);\nexpect(performance.now() - armedAt).toBeGreaterThan');
        return source + '\nconsole.error("TEST LOADED ' + hash + '");';
      }
      if (id.endsWith("/src/app.ts")) {
        const original = 'socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());';
        const limit = PROBE_LIMIT === undefined ? "upgradeLimitMs" : String(Number(PROBE_LIMIT));
        const timer = PROBE_LIMIT === "0" ? 'console.error("TIMER OMITTED");' : [
          'console.error("TIMER ARMING", ' + limit + ');',
          'socket.setTimeout?.(' + limit + ', () => {',
          'console.error("TIMER FIRED", ' + limit + ');',
          'socket.destroy();',
          '});',
        ].join("\n");
        if (PROBE_LIMIT === undefined && PROBE_STALL !== "before-arm" && PROBE_STALL !== "after-arm") {
          return source + '\nconsole.error("APP LOADED");';
        }
        const wrapped = [PROBE_STALL === "before-arm" ? stall : "", timer, PROBE_STALL === "after-arm" ? stall : ""];
        return replace(source, original, wrapped.join("\n")) + '\nconsole.error("APP LOADED");';
      }
    },
  }],
};
