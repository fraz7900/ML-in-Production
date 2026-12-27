import { createHash } from "node:crypto";

const { PROBE_STALL, PROBE_LIMIT, PROBE_NO_EVENT } = process.env;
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
        } else if (PROBE_STALL !== undefined) {
          source = replace(source, wait + "\n    " + pause,
            wait + '\nsetTimeout(() => {' + stall + '}, ' + Number(PROBE_STALL) + ');\n' + pause);
        }
        if (PROBE_NO_EVENT) {
          source = replace(source, 'app.server.once("upgrade", () => { upgradedAt', 'app.server.once("unused", () => { upgradedAt');
        }
        if (PROBE_LIMIT) {
          source = replace(source, 'expect(performance.now() - upgradedAt).toBeGreaterThan',
            'console.error("ELAPSED FROM UPGRADE", performance.now() - upgradedAt);\nexpect(performance.now() - upgradedAt).toBeGreaterThan');
        }
        return source + '\nconsole.error("TEST LOADED ' + hash + '");';
      }
      if (id.endsWith("/src/app.ts") && PROBE_LIMIT !== undefined) {
        const limit = Number(PROBE_LIMIT);
        return replace(source, 'socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());', [
          'console.error("FAULT ARMED ' + limit + '");',
          'socket.setTimeout?.(' + limit + ', () => {',
          'console.error("FAULT FIRED ' + limit + '");',
          'socket.destroy();',
          '});',
        ].join("\n")) + '\nconsole.error("APP FAULT LOADED");';
      }
    },
  }],
};
