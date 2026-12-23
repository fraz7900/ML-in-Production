import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { likeAdb, phoneShell, type LikeAdbOptions } from "./phone-adb-double.js";
import {
  APP_LAUNCH_URL,
  APP_PACKAGE,
  checkPhoneHealth,
  checkPhones,
  prepareAppOnPhone,
  verifyReversePortsFree,
  type ExecResult,
  type PhoneInfo,
} from "./phone-test-phones.js";

const phone: PhoneInfo = { serial: "FAKE_ONE", index: 1, androidVersion: "14", apiLevel: "34", abi: "arm64-v8a" };
const ok = (stdout = ""): ExecResult => ({ ok: true, stdout, stderr: "", code: 0 });
const failed = (code: number, stderr: string): ExecResult => ({ ok: false, stdout: "", stderr, code });
const LINE = `package:${APP_PACKAGE}\n`;

/** A phone behind a real shell; `say` gives its answer to the words it saw. */
function fake(say: (words: string) => ExecResult, options?: LikeAdbOptions) {
  const seen: string[][] = [];
  const adb = likeAdb(async (_adb, args) => {
    seen.push(args.slice(args[2] === "shell" ? 3 : 2));
    return say(args.join(" "));
  }, options);
  return { adb, seen };
}
const installs = (seen: string[][]) => seen.filter((words) => words[0] === "install").length;

describe("adb shell as it is", () => {
  it("the double splits an unquoted & as the phone's shell does", () => {
    assert.equal(phoneShell(["am", "start", "-d", "a?b&c=1", "pack.age"]).status, 127);
    assert.deepEqual(phoneShell(["date", "+%s"]).commands, [["date", "+%s"]]);
  });

  it("901: am gets the link as one word", async () => {
    const { adb, seen } = fake((words) => (words.includes("pm list") ? ok(LINE) : ok()));
    assert.equal(await prepareAppOnPhone("adb", phone, "a.apk", adb), null);
    assert.deepEqual(seen.at(-1), ["am", "start", "-a", "android.intent.action.VIEW", "-d", APP_LAUNCH_URL, APP_PACKAGE]);
  });

  it("906: installs only after an answer that says the app is not there", async () => {
    for (const [name, answer, count] of [
      ["offline", failed(1, "error: device offline"), 0],
      ["something else on stdout", ok("Error: no service\n"), 0],
      ["nothing listed", ok(), 1],
      ["only a longer name", ok(`package:${APP_PACKAGE}.debug\n`), 1],
      ["listed", ok(LINE), 0],
      ["listed, with a doubled \\r", ok(`package:${APP_PACKAGE}\r\r\n`), 0],
    ] as const) {
      const { adb, seen } = fake((words) => (words.includes("pm list") ? answer : ok()));
      const error = await prepareAppOnPhone("adb", phone, "a.apk", adb);
      assert.equal(installs(seen), count, name);
      assert.equal(error !== null, name === "offline" || name === "something else on stdout", `${name}: ${error}`);
    }
  });

  it("reads \\r\\n and adb's warnings on stderr beside a good answer", async () => {
    const options = { crlf: true, warning: "adb: warning: daemon not running; starting now" };
    const answers = (words: string) => {
      if (words === "devices") return ok("List of devices attached\nFAKE_ONE\tdevice\n");
      if (words.includes("date")) return ok("100\n");
      if (words.includes("pm list")) return ok(LINE);
      if (words.includes("--list")) return ok("UsbFfs tcp:9000 tcp:9000\n");
      return ok("34\n");
    };
    const { adb, seen } = fake(answers, options);
    const checked = await checkPhones("adb", 1, adb, () => 100_000);
    assert.ok("phones" in checked && checked.phones[0]!.apiLevel === "34", JSON.stringify(checked));
    assert.equal(await prepareAppOnPhone("adb", phone, "a.apk", adb), null);
    assert.equal(installs(seen), 0);
    assert.equal(await verifyReversePortsFree("adb", phone, adb), null);
  });

  it("908: only the phone's side of a mapping counts, and the advice names no serial", async () => {
    const check = (row: string) => verifyReversePortsFree("adb", phone, async () => ok(`${row}\n`));
    assert.equal(await check("UsbFfs tcp:30001 tcp:9000"), null);
    assert.equal(await check("UsbFfs tcp:9000 tcp:8081"), null);
    const busy = await check("UsbFfs tcp:8081 tcp:9000");
    assert.match(busy!, /^Port 8081 is already mapped on phone 1\..*--stop.*unplug/);
    assert.doesNotMatch(busy!, /serial|FAKE/);
  });

  it("909: each clock is compared at its own moment, and a slow answer is said as slow", async () => {
    const run = async (slowMs: number, offS: number) => {
      let now = 100_000;
      return checkPhones("adb", 1, async (_adb, args) => {
        // A slow listing before the clock is asked must not count against the phone.
        if (args[0] === "devices") {
          now += 20_000;
          return ok("FAKE_ONE\tdevice\n");
        }
        if (!args.includes("date")) return ok("34\n");
        now += slowMs;
        return ok(`${Math.floor(now / 1000) + offS}\n`);
      }, () => now);
    };
    assert.ok("phones" in (await run(0, 0)));
    for (const off of [100, -100]) {
      assert.match(JSON.stringify(await run(0, off)), /clock is more than 10 seconds off/, `${off}`);
    }
    const slow = JSON.stringify(await run(11_000, 0));
    assert.match(slow, /took \d+ s to answer/);
    assert.doesNotMatch(slow, /clock/);
  });

  it("913: without curl it asks with toybox nc, and says so when neither answers", async () => {
    const noCurl = failed(127, "/system/bin/sh: curl: inaccessible or not found");
    const health = (nc: ExecResult) => fake((words) => (words.includes("curl") ? noCurl : nc));
    const good = health(ok("HTTP/1.1 200 OK\r\n\r\n{}"));
    assert.equal(await checkPhoneHealth("adb", phone, good.adb), null);
    assert.deepEqual(good.seen[1], ["toybox", "nc", "-w", "5", "-W", "5", "127.0.0.1", "3000", "GET /health HTTP/1.0\r"]);
    for (const answer of [ok(), ok("HTTP/1.1 503 Service Unavailable\r\n"), failed(127, "toybox: not found")]) {
      assert.match((await checkPhoneHealth("adb", phone, health(answer).adb))!, /no curl.*toybox nc/);
    }
    const unreached = fake(() => failed(7, "curl: (7) Failed to connect"));
    assert.equal(await checkPhoneHealth("adb", phone, unreached.adb), "phone 1 could not reach /health.");
    assert.equal(unreached.seen.length, 1);
  });
});
