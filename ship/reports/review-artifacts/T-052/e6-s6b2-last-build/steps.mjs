// Scratch: the restore steps, one command after the other, on one simulated restored database. No server is started.
import { spawnSync } from "node:child_process";

const schema = process.argv[2];
const url = new URL("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t052s6bn_test");
url.searchParams.set("options", `-c search_path=${schema}`);
const env = { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: url.href, ERASING: "off", CONSENT_ERA: "9" };
const run = (label, args) => {
  const done = spawnSync(process.execPath, ["--import", "tsx", ...args], { env, encoding: "utf8", timeout: 60_000 });
  console.log(`--- ${label} (exit ${done.status})\n${done.stdout}${done.stderr}`.trimEnd());
};
const show = () => run("what stands", ["data/t052-s6bn/restored.mts", "show", schema]);
const erase = (...words) => run(`erase ${words.join(" ")}`, ["src/safety/erase/main.ts", ...words]);

run("ANALYZE", ["data/t052-s6bn/restored.mts", "analyze", schema]);
erase("check");
erase("dry-run");
erase("go-on");
erase("go-on", "--yes");
erase("check");
erase("dry-run");
show();
