// node data/s4-4i-opus-r1/metro.mjs   Metro's last lines: what is kept, what is filtered, and what the screen says when they could not be kept.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { join } from "node:path";
import { dir, rig, run, START, show } from "./lib.mjs";
const { startMetroProcess } = await import("../../projects/yaarian/scripts/phone-test-servers.ts");
const freePort = async () => { const s = createServer().listen(0, "127.0.0.1"); await once(s, "listening"); const { port } = s.address(); await new Promise((d) => s.close(d)); return port; };
const LINES = [
  "Starting Metro Bundler", "Waiting on exp+yaarian://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081",
  "Android Bundled 4113ms apps/mobile/index.ts (1175 modules)", "Logged in as @some_person",
  " LOG  call from {\"handle\":\"quiet_otter\",\"token\":\"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc\"}",
  " LOG  wss://127.0.0.1:17880/rtc?access_token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc", " LOG  Authorization: Bearer abcdef",
  " LOG  candidate:1 1 udp 2122 192.168.1.23 50000 typ host", " LOG  candidate:2 1 udp 2122 fe80::1ff:fe23:4567:890a 50000 typ host",
  " ERROR  TypeError: x is not a function, at /home/someone/projects/yaarian/apps/mobile/src/a.ts:3:4", " LOG  phone FAKE_ONE and fake_one, model: SM-S911B, Pixel 8 Pro",
  " LOG  serial%3DFAKE_ONE", " LOG  C:\\Users\\Someone\\x", " LOG  mail person@example.org", " WARN  red screen: boom",
];
const metro = join(dir, "metro-bin");
const write = (port) => writeFileSync(metro, `#!${process.execPath}\nfor (const l of ${JSON.stringify(LINES)}) console.log(l);\nprocess.stdout.write(" LOG  half a line FAKE_O"); setTimeout(() => process.stdout.write("NE rest\\n"), 30);\nrequire("node:net").createServer().listen(${port}, "127.0.0.1");\n`, { mode: 0o700 });
{
  const port = await freePort(), logPath = join(dir, "metro.log");
  write(port); chmodSync(metro, 0o700);
  const secrets = [];
  const h = await startMetroProcess(port, { metroBin: metro, logPath, secrets });
  secrets.push("FAKE_ONE");
  await new Promise((d) => setTimeout(d, 200));
  await h.stop();
  const text = readFileSync(logPath, "utf8");
  show("the file", text);
  show("seen in it", ["FAKE_ONE", "someone", "quiet_otter", "eyJ", "192.168", "fe80", "abcdef", "SM-S911B", "Pixel 8", "some_person", "example.org"].filter((w) => text.toLowerCase().includes(w.toLowerCase())));
}
{ // The file cannot be written: what does the run say about it?
  const port = await freePort();
  write(port);
  const folder = join(dir, "locked"); mkdirSync(folder);
  const r = rig();
  r.deps.metroLogPath = join(folder, "phone-test-metro.log");
  r.deps.startMetro = (o) => startMetroProcess(port, { ...o, metroBin: metro });
  chmodSync(folder, 0o500);
  const code = await run(START, r.deps);
  chmodSync(folder, 0o700);
  show("a Metro file that cannot be written", { code, said: r.lines.filter((l) => l.includes("stop Metro")), "the file is there": existsSync(r.deps.metroLogPath) });
}
process.exit(0);
