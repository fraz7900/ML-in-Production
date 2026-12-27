import { execFileSync } from "node:child_process";
import astra from "./astra.mjs";

const { REV, MODE, STALL_AT } = process.env;
const file = "projects/yaarian/services/backend/src/upgrade.test.ts";
const baseline = "3087b4e93a3bc3dd8c1b4c24268e12b778279564";
const stuck = '    client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);';
const replace = (source, text, replacement) => {
  if (source.split(text).length !== 2) throw new Error(`source drift: ${text}`);
  return source.replace(text, () => replacement);
};

export default { ...astra, plugins: [{ name: "dress-fix5-timing", enforce: "pre", transform(source, id) {
  if (id.endsWith("/src/upgrade.test.ts")) {
    if (REV === "before") source = execFileSync("git", ["show", `${baseline}:${file}`], { encoding: "utf8" });
    if (MODE === "first" || MODE === "preaccept") {
      const block = `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
    process.stderr.write("PROBE stalled 600 before accept " + accepted + "\\n");`;
      const count = `    let accepted = 0;
    app.server.on("connection", () => { accepted++; });
${stuck}`;
      if (REV === "before") {
        source = replace(source, `${stuck}\n    await pause(500);`, `${count}
    const pending = pause(500);
    ${block}
    await pending;
    process.stderr.write("PROBE accepted at sample " + accepted + "\\n");`);
      } else {
        source = replace(source, stuck, `${count}
    ${block}`);
      }
    }
    if (MODE === "stall") {
      const start = source.indexOf(stuck);
      const prefix = source.slice(0, start);
      const rest = source.slice(start);
      source = prefix + replace(rest.slice(0, rest.indexOf("\n  });")), "    await pause(500);",
        `    setTimeout(() => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
      process.stderr.write("PROBE stalled 600 at ${Number(STALL_AT)}\\n"); }, ${Number(STALL_AT)});
    await pause(500);`) + rest.slice(rest.indexOf("\n  });"));
    }
    return `${source}\nprocess.stderr.write("TEST ${REV} ${MODE}\\n");`;
  }
  if (["stale", "cut", "early"].includes(MODE) && id.endsWith("/src/app.ts")) {
    return astra.plugins[0].transform(source, id);
  }
} }] };
