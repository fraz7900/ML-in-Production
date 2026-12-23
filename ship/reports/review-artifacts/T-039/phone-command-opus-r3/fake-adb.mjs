#!/usr/bin/env node
// Stand-in for adb: state in FAKE_STATE, `shell` words are joined and read by /bin/sh. Reaches nothing.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const state = process.env.FAKE_STATE;
const args = process.argv.slice(2);
appendFileSync(join(state, "log"), `${args.join(" ")}\n`);
const file = join(state, "maps");
const maps = () => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : []);
const save = (rows) => writeFileSync(file, rows.map((r) => `${r}\n`).join(""));
if (args[0] === "devices") {
  console.log("List of devices attached\nFAKE_ONE\tdevice\nFAKE_TWO\tdevice\n");
  process.exit(0);
}
const serial = args[1];
const rest = args.slice(2);
if (rest[0] === "reverse") {
  if (rest[1] === "--list") console.log(maps().filter((r) => r.startsWith(serial)).map((r) => `UsbFfs ${r.split(" ").slice(1).join(" ")}`).join("\n"));
  else if (rest[1] === "--remove") {
    if (!maps().some((r) => r.startsWith(`${serial} ${rest[2]} `))) { console.error("adb: error: listener not found"); process.exit(1); }
    save(maps().filter((r) => !r.startsWith(`${serial} ${rest[2]} `)));
  } else save([...maps(), `${serial} ${rest[2]} ${rest[3]}`]);
  process.exit(0);
}
if (rest[0] === "install") {
  await new Promise((d) => setTimeout(d, 900));
  writeFileSync(join(state, `installed-${serial}`), "");
  process.exit(0);
}
const listed = existsSync(join(state, `installed-${serial}`)) ? "echo package:com.anonymous.yaarian" : ":";
const phone = `getprop() { echo 34; }; pm() { ${listed}; }; am() { echo "Starting"; }; curl() { echo '{}'; }; toybox() { :; }\n`;
const run = spawnSync("/bin/sh", ["-c", phone + rest.slice(1).join(" ")], { encoding: "utf8" });
process.stdout.write(run.stdout);
process.stderr.write(run.stderr);
process.exit(run.status ?? 1);
