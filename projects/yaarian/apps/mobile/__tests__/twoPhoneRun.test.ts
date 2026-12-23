import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Checks for docs/two-phone-run.md and scripts/two-phone-run.sh (T-020 phase 2, review T-020.2).
 * Ported from the round-1 reproductions (F-T-020-101 to 111): the doc is read as text and the helper runs with
 * shell-function doubles for adb, node, docker and curl. No phone, network or Gradle is involved.
 * T020_MOBILE_DIR points the checks at another copy of apps/mobile (used to prove they fail on the old files).
 */
const mobile = process.env.T020_MOBILE_DIR ?? join(__dirname, "..");
const root = join(__dirname, "..", "..", "..");
const SCRIPT = join(mobile, "scripts", "two-phone-run.sh");
const doc = readFileSync(join(mobile, "docs", "two-phone-run.md"), "utf8");
const rows = new Map<number, string>();
for (const match of doc.matchAll(/^\| (\d+) \| (.*)$/gm)) rows.set(Number(match[1]), match[2] ?? "");
const row = (n: number): string => rows.get(n) ?? "";
const overall = doc.split("\n").find((line) => line.startsWith("Overall")) ?? "";

const STUBS = String.raw`
exec 3>&1
LISTMODE=$LISTMODE
adb() {
  echo "TRACE $*" >&3
  case "$3" in
    get-state) if [[ $FAULT == gone && $2 == fakeB ]]; then return 1; fi; echo device ;;
    reverse)
      if [[ $FAULT == gone && $2 == fakeB ]]; then return 1; fi
      if [[ $FAULT == reverse && $2 == fakeB && "$*" == *" tcp:7881 "* ]]; then return 1; fi
      if [[ $4 == --list ]]; then
        echo "Usb tcp:9191 tcp:9191"
        if [[ $LISTMODE == conflict ]]; then echo "Usb tcp:3000 tcp:3999"; fi
        if [[ $LISTMODE == metro ]]; then echo "Usb tcp:8081 tcp:8081"; fi
        if [[ $LISTMODE != other && $LISTMODE != conflict && $LISTMODE != metro ]]; then
          for port in 3000 7880 7881 8081; do echo "Usb tcp:$port tcp:$port"; done
        fi
      fi ;;
  esac
}
node() { if [[ $FAULT == node ]]; then return 42; fi; echo v24.0.0; }
docker() {
  case "$*" in
    "ps "*)
      if [[ $FAULT == dockerdown ]]; then return 1; fi
      if [[ $FAULT != nolk && "$*" == *"com.docker.compose.project=yaarian-two-phone "* &&
        "$*" == *"com.docker.compose.service=livekit "* ]]; then echo fakelk; fi ;;
    *Config.Env*)
      if [[ $FAULT == noovr ]]; then echo 'LIVEKIT_CONFIG={"room":{"auto_create":false}}'
      else echo 'LIVEKIT_CONFIG={"rtc":{"tcp_port":7881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'; fi ;;
    *Config.Cmd*)
      if [[ $FAULT == noovr ]]; then echo '["--dev","--keys","devkey: secret"]'
      else echo '["--dev","--node-ip","127.0.0.1","--keys","devkey: secret"]'; fi ;;
    "port "*) printf '%s\n' "7880/tcp -> 127.0.0.1:7880" "7881/tcp -> 127.0.0.1:${"$"}{YAARIAN_LK_TCP:-7881}" ;;
  esac
}
curl() { [[ $FAULT != offline ]]; }
source "$0"
`;

let javaHome = "";
beforeAll(() => {
  javaHome = mkdtempSync(join(tmpdir(), "t020-java-"));
  const bin = join(javaHome, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "java"), "#!/bin/sh\n");
  chmodSync(join(bin, "java"), 0o755);
});
afterAll(() => rmSync(javaHome, { recursive: true, force: true }));

function invoke(args: string[], fault = "", env: Record<string, string> = {}, extra = "") {
  const childEnv: Record<string, string> = {
    PATH: "/usr/bin:/bin",
    JAVA_HOME: javaHome,
    ANDROID_HOME: "/usr",
    FAULT: fault,
    ...env,
  };
  const stubs = STUBS.replace('source "$0"', `${extra}\nsource "$0"`);
  const result = spawnSync("/bin/bash", ["-c", stubs, SCRIPT, ...args, "fakeA", "fakeB"], {
    encoding: "utf8",
    timeout: 10000,
    env: childEnv as NodeJS.ProcessEnv,
  });
  const log = `${result.stdout}${result.stderr}`;
  const trace = log.split("\n").filter((line) => line.startsWith("TRACE") && line.includes(" reverse "));
  return { status: result.status, log, trace, writes: trace.filter((line) => !line.includes("--list")) };
}

describe("two-phone helper (F-T-020-104, 105, 107, 110)", () => {
  it("controls: check-only passes, offline fails, a failed reverse fails, a custom TCP port is mapped", () => {
    expect(invoke(["--check-only"])).toMatchObject({ status: 0, trace: [] });
    expect(invoke([], "offline")).toMatchObject({ status: 1, trace: [] });
    expect(invoke([], "reverse", { LISTMODE: "other" }).status).toBe(1);
    const { status, trace } = invoke([], "", { YAARIAN_LK_TCP: "17881", LISTMODE: "other" });
    expect(status).toBe(0);
    for (const phone of ["fakeA", "fakeB"]) {
      for (const port of [3000, 7880, 7881, 8081]) {
        const target = port === 7881 ? 17881 : port;
        expect(trace.some((line) => line.includes(phone) && line.endsWith(`tcp:${port} tcp:${target}`))).toBe(true);
      }
    }
  });

  it("104: cleanup removes only this run's four mappings, never --remove-all or an unrelated rule", () => {
    const { status, trace, writes } = invoke(["--clear"]);
    expect(status).toBe(0);
    expect(writes.some((line) => line.includes("--remove-all") || line.includes("9191"))).toBe(false);
    for (const phone of ["fakeA", "fakeB"]) {
      for (const port of [3000, 7880, 7881, 8081]) {
        expect(trace).toContain(`TRACE -s ${phone} reverse --remove tcp:${port}`);
      }
    }
  });

  it("104: setup refuses a phone port that already maps elsewhere and writes nothing", () => {
    const { status, writes } = invoke([], "", { LISTMODE: "conflict" });
    expect(status).not.toBe(0);
    expect(writes).toEqual([]);
  });

  it("105: cleanup runs without healthy services and still reports an unreachable phone", () => {
    const offline = invoke(["--clear"], "offline");
    expect(offline.status).toBe(0);
    expect(offline.trace.length).toBeGreaterThan(0);
    const gone = invoke(["--clear"], "gone");
    expect(gone.status).not.toBe(0);
    expect(gone.trace.some((line) => line.includes("fakeA") && line.includes("--remove"))).toBe(true);
  });

  it("107: a failed node probe fails the prerequisites", () => {
    expect(invoke(["--check-only"], "node").status).not.toBe(0);
  });

  it("110: overlapping or invalid phone ports fail before any adb write", () => {
    const overlap = invoke([], "", { YAARIAN_LK_PORT: "7881", YAARIAN_LK_TCP: "17881" });
    expect(overlap.status).not.toBe(0);
    expect(overlap.trace).toEqual([]);
    expect(invoke([], "", { YAARIAN_LK_PORT: "abc" }).status).not.toBe(0);
  });
});

describe("round 2 (F-T-020-104, 105, 107, 110, 202, 203, 204)", () => {
  it("104: a pre-existing identical rule on a needed port is refused, never adopted and later removed", () => {
    const setup = invoke([], "", { LISTMODE: "metro" });
    expect(setup.status).not.toBe(0);
    expect(setup.writes).toEqual([]);
  });

  it("105: cleanup removes all four mappings on phone A with services offline, and fails only for phone B gone", () => {
    for (const fault of ["offline", "gone"]) {
      const { status, trace } = invoke(["--clear"], fault);
      expect(status).toBe(fault === "gone" ? 1 : 0);
      expect(trace.filter((line) => line.includes("fakeA reverse --remove")).length).toBe(4);
    }
  });

  it("107: a missing node (no function, no PATH entry) fails the prerequisites with a node message", () => {
    const tools = ["sort", "wc", "awk", "grep"].map((t) => `${t}() { /usr/bin/${t} "$@"; }`).join("\n");
    const env = { PATH: "/nonexistent" };
    expect(invoke(["--check-only"], "", env, tools).status).toBe(0);
    const missing = invoke(["--check-only"], "", env, `${tools}\nunset -f node`);
    expect(missing.status).toBe(1);
    expect(missing.log).toContain("FAIL  node 24");
  });

  it("110: non-canonical or oversized ports and regex-like ports are rejected before any adb call, even for --clear", () => {
    for (const port of ["07881", "9999999999999999999999999"]) {
      const result = invoke([], "", { YAARIAN_LK_PORT: port, YAARIAN_LK_TCP: "17881" });
      expect(result.status).not.toBe(0);
      expect(result.log).not.toContain("TRACE");
    }
    const clear = invoke(["--clear"], "", { LISTMODE: "conflict", YAARIAN_BACKEND_PORT: "3.*" });
    expect(clear.status).not.toBe(0);
    expect(clear.log).not.toContain("TRACE");
  });

  it("202: a parser failure stops setup with no writes and makes cleanup fail", () => {
    const setup = invoke([], "", { LISTMODE: "conflict" }, "awk() { return 2; }");
    expect(setup.status).not.toBe(0);
    expect(setup.writes).toEqual([]);
    expect(invoke(["--clear"], "", {}, "grep() { return 2; }").status).not.toBe(0);
  });

  it("203: the documented read command does not export the phone ids", () => {
    const command = doc.split("\n").find((line) => line.startsWith("read -rs")) ?? "";
    const result = spawnSync("/bin/bash", ["-c", `${command}\n/bin/bash -c '[[ -z $A && -z $B ]]'`], {
      encoding: "utf8",
      env: {} as NodeJS.ProcessEnv,
      input: "fakeA\nfakeB\n",
    });
    expect(result.status).toBe(0);
  });

  it("204: signalling stays on 7880 (helper refuses another port) and the room probe targets 7880", () => {
    const result = invoke([], "", { YAARIAN_LK_PORT: "17880", LISTMODE: "other" });
    expect(result.status).not.toBe(0);
    expect(result.writes).toEqual([]);
    expect(doc).toContain("RoomServiceClient('http://127.0.0.1:7880'");
  });
});

describe("two-phone checklist (F-T-020-101, 102, 103, 106, 108, 109, 111)", () => {
  it("101: PASS needs selected ICE/TCP 7881 evidence on both phones", () => {
    for (const requirement of [/TCP/i, /7881/, /both|each|A and B/i]) {
      expect(`${row(8)} ${overall}`).toMatch(requirement);
    }
    expect(doc).not.toMatch(/Audio path.*if known/);
  });

  it("102: steps 12 and 13 probe room absence and require an immediate local stop", () => {
    const config = readFileSync(join(root, "services/backend/src/config.ts"), "utf8");
    expect(Number(/ROOM_CLEANUP_ALERT_ATTEMPTS: .*?default\((\d+)\)/.exec(config)?.[1])).toBeGreaterThan(1);
    // F-T-020-201: the reviewer's exact assertion, attempts and age together (a warning at 1 attempt or 3 s).
    const threshold = (key: string) => Number(new RegExp(`${key}: .*?default\\((\\d+)\\)`).exec(config)?.[1]);
    const warn = 1 >= threshold("ROOM_CLEANUP_ALERT_ATTEMPTS") || 3 >= threshold("ROOM_CLEANUP_ALERT_AGE_SECONDS");
    expect(warn).toBe(false);
    for (const n of [12, 13]) {
      expect(row(n)).toMatch(/ListRooms|room_cleanup\b|room probe|verify.*absence|confirm.*absen|room list/i);
      expect(row(n)).toMatch(/immediat|at once/i);
    }
  });

  it("103: Expo is started on loopback with a fixed port", () => {
    const cmd = doc.split("\n").find((line) => line.includes("expo start ")) ?? "";
    expect(cmd).toContain("--localhost");
    expect(cmd).toContain("--port");
  });

  it("106: the handle examples are valid DisplayHandle values", () => {
    const common = readFileSync(join(root, "packages/shared/src/common.ts"), "utf8");
    const source = /export const DisplayHandle =[\s\S]*?\.regex\(\/(\^[^/]+\$)\//.exec(common)?.[1] ?? "";
    const pattern = new RegExp(source);
    const examples = [...doc.matchAll(/phone [AB] = "([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(examples.length).toBeGreaterThan(0);
    expect(examples.filter((example) => !pattern.test(example))).toEqual([]);
  });

  it("108: step 8 ends its call, and a call ended by the interruption is re-established before step 12", () => {
    if (row(11).includes("ends cleanly")) {
      expect(`${row(11)}${row(12)}`).toMatch(/re-?dial|new call|fresh call|another call|call again|re-?establish/i);
    }
    expect(`${row(8)}${row(9)}`).toMatch(/end (?:this|the|that|any|current)|hang up/i);
  });

  it("109: the teardown Compose file resolves from the stated working directory", () => {
    const line = row(14);
    const command = /docker compose [^`]+/.exec(line)?.[0] ?? "";
    const file = /-f (\S+)/.exec(command)?.[1] ?? "";
    const cwd = line.includes("cd ../..") || line.includes("from `projects/yaarian/`") ? join(root) : mobile;
    expect(() => readFileSync(join(cwd, file))).not.toThrow();
  });

  it("111: no home-relative toolchain exports and no blanket no-install promise", () => {
    expect(doc).not.toMatch(/export (JAVA_HOME|ANDROID_HOME)=~/);
    expect(doc).not.toMatch(/Nothing is installed or downloaded/i);
  });
});
