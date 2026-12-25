// Which fault is noticed, by which test. Argument: the log of the fault run (a line "PASS|FAIL fault path" for each file).
const log = require("node:fs").readFileSync(process.argv[2], "utf8").replace(/\u001b\[[0-9;]*m/g, "");
const names = ["none", ...Object.keys(require("./faults.js"))];
for (const name of names) {
  const files = [...log.matchAll(new RegExp(`^(PASS|FAIL) +${name} .*?(suspended\\w*)\\.test`, "gm"))].map(([, how, file]) => `${file} ${how}`);
  const put = name === "none" || log.includes(`fault ${name} put in`);
  console.log(`${name}: ${put ? "" : "NOT PUT IN "}${files.some((file) => file.endsWith("FAIL")) ? "noticed" : "NOT NOTICED"} (${files.join(", ")})`);
}
