import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scenario = process.env.DRESS_FIX2_CASE;
const repo = fileURLToPath(new URL("../../", import.meta.url));
const baselineTest = "faa74ed440f68e16ea6e5947b8979b98abc948d1:projects/yaarian/services/backend/src/upgrade.test.ts";
const wait = `    const waited = pause(300);
    const stalledAt = performance.now();
    while (performance.now() - stalledAt < 400) { /* simulate a stalled worker */ }
    await waited;
`;

function replaceOnce(source, oldText, newText) {
  if (source.split(oldText).length !== 2) throw new Error(`Expected one match for ${oldText}`);
  return source.replace(oldText, newText);
}

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "dress-fix2-faults",
    enforce: "pre",
    transform(source, id) {
      if (id.endsWith("/src/upgrade.test.ts") && scenario.startsWith("stall-")) {
        if (scenario.endsWith("-before")) {
          source = execFileSync("git", ["show", baselineTest], { cwd: repo, encoding: "utf8" });
        }
        if (scenario.startsWith("stall-408-")) {
          const connect = "    const one = client(await startServer(app, 0), partial);\n";
          const assertion = "    expect(await letGo(app, 4_000)).not.toBeNull();";
          source = replaceOnce(source, connect + "    await pause(300);\n" + assertion,
            "    let observed = 0;\n    app.server.on('connection', () => { observed += 1; });\n" + connect + wait +
            `    const released = await letGo(app, 4_000);
    process.stderr.write(\`stall-observation accepted=\${observed} released=\${released !== null}\\n\`);
    expect(released).not.toBeNull();`);
        } else {
          const connect = '    client(await startServer(app, 0), upgradeRequest("/v1/discovery"), false);\n';
          const assertion = "    expect(await letGo(app, 2_000)).not.toBeNull();";
          source = replaceOnce(source, connect + "    await pause(300);\n" + assertion,
            "    let observed = 0;\n    app.server.on('connection', () => { observed += 1; });\n" + connect + wait +
            `    const released = await letGo(app, 2_000);
    process.stderr.write(\`stall-observation accepted=\${observed} released=\${released !== null}\\n\`);
    await expect.poll(() => held(app)).toBe(1);
    process.stderr.write("fault-observation socket still held\\n");
    expect(released).not.toBeNull();`);
        }
        process.stderr.write(`loaded-test=${scenario}\n`);
        return source;
      }
      if (!id.endsWith("/src/app.ts")) return;

      if (scenario.startsWith("stall-unread-")) {
        return replaceOnce(source,
          'if (request.headers.upgrade !== undefined) response.once("finish", () => request.socket?.destroy());',
          'if (request.headers.upgrade !== undefined) response.once("finish", () => process.stderr.write("loaded-fault=keep-refused-upgrade\\n"));');
      }
      if (scenario === "timeout-ineffective") {
        source = replaceOnce(source, "connectionsCheckingInterval: TIMEOUT_CHECK_MS",
          "connectionsCheckingInterval: TIMEOUT_CHECK_MS * 60");
        return replaceOnce(source, "  app.server.on(\"request\", owe);",
          '  app.server.on("request", owe);\n  app.server.on("request", () => process.stderr.write("loaded-fault=timeout-ineffective\\n"));');
      }
      if (scenario === "cut-without-answer") {
        return replaceOnce(source, "  const app = Fastify<RawServerDefault>({", `  const app = Fastify<RawServerDefault>({
    clientErrorHandler: (error, socket) => {
      if ("code" in error && error.code === "ERR_HTTP_REQUEST_TIMEOUT") process.stderr.write("loaded-fault=cut-without-answer\\n");
      socket.destroy();
    },`);
      }
    },
  }],
};
