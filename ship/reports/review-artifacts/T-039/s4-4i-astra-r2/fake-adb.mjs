#!/usr/bin/env node
// Stand-in for adb: state in FAKE_STATE. Reaches nothing. A file `hang` there holds words; a command with them never answers and ignores SIGTERM.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const state = process.env.FAKE_STATE;
const args = process.argv.slice(2);
const words = args.join(" ");
appendFileSync(join(state, "log"), `${words}\n`);
const hang = join(state, "hang");
if (existsSync(hang) && words.includes(readFileSync(hang, "utf8").trim())) {
  process.on("SIGTERM", () => {});
  appendFileSync(join(state, "hanging"), `${process.pid}\n`);
  setTimeout(() => process.exit(9), 20_000);
  await new Promise(() => {});
}
const file = join(state, "maps");
const maps = () => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : []);
const save = (rows) => writeFileSync(file, rows.map((r) => `${r}\n`).join(""));
const [, serial, verb, option] = args;
if (words === "devices") console.log("List of devices attached\nFAKE_ONE\tdevice\nFAKE_TWO\tdevice\n");
else if (verb === "reverse" && option === "--list") console.log(maps().filter((r) => r.startsWith(serial)).map((r) => `UsbFfs ${r.split(" ").slice(1).join(" ")}`).join("\n"));
else if (verb === "reverse" && option === "--remove") {
  if (!maps().some((r) => r.startsWith(`${serial} ${args[4]} `))) { console.error("adb: error: listener not found"); process.exit(1); }
  if (words.includes("FAKE_ONE reverse --remove tcp:3000")) {
    writeFileSync(join(state,"sent"),String(process.pid));
    await new Promise(d=>setTimeout(d,950));
  }
  save(maps().filter((r) => !r.startsWith(`${serial} ${args[4]} `)));
} else if (verb === "reverse") {
  if (maps().some((r) => r.startsWith(`${serial} ${args[4]} `))) { console.error("adb: error: cannot rebind existing socket"); process.exit(1); }
  save([...maps(), `${serial} ${args[4]} ${args[5]}`]);
} else if (words.includes("date +%s")) console.log(Math.floor(Date.now() / 1000));
else if (words.includes("pm list")) console.log("package:com.anonymous.yaarian");
else console.log("34");
