import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Tests for T-039 S0:
 * - scripts/phone-test-livekit.sh with a docker double on PATH (no real docker mutation).
 * - infra/docker-compose.phone-test.yml checked via `docker compose config` and against base image.
 * - Taken-over TCP transport test (scripts/e2e-media-tcp.test.ts) via tsx --test.
 */

const yaarianDir = join(__dirname, "..", "..", "..");
const scriptPath = join(yaarianDir, "scripts", "phone-test-livekit.sh");
const baseComposePath = join(yaarianDir, "infra", "docker-compose.yml");
const phoneComposePath = join(yaarianDir, "infra", "docker-compose.phone-test.yml");
const dataDir = join(yaarianDir, "data");
const idFile = join(dataDir, "phone-test-livekit.id");

const FAKE_ID = "a".repeat(64);
const OTHER_ID = "b".repeat(64);
const DEV_KEY = "devkey";
const DEV_SECRET = "secret"; // pragma: allowlist secret
const EXPECTED_CONFIG =
  '{"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}';
const EXPECTED_PORTS = "7880/tcp -> 127.0.0.1:17880\n17881/tcp -> 127.0.0.1:17881";

const DOCKER_STUB = [
  '#!/usr/bin/env bash',
  'set -euo pipefail',
  'echo "DOCKER $*" >> "$FAKE_TRACE"',
  'sub="${1:-}"',
  'shift || true',
  'case "$sub" in',
  '  ps)',
  '    if [[ "${FAKE_ALREADY_RUNNING:-}" == "1" ]]; then',
  '      echo "$FAKE_CID"',
  '    elif [[ -f "$FAKE_STATE" && "$(cat "$FAKE_STATE")" == "running" ]]; then',
  '      echo "$FAKE_CID"',
  '    fi',
  '    ;;',
  '  compose)',
  '    echo "running" > "$FAKE_STATE"',
  '    ;;',
  '  inspect)',
  '    fmt=""',
  '    while [[ "$#" -gt 0 ]]; do',
  '      case "$1" in',
  '        --format) fmt="$2"; shift 2 ;;',
  '        *) target="$1"; shift ;;',
  '      esac',
  '    done',
  '    case "$fmt" in',
  '      *\'Config.Labels "com.docker.compose.project"\'*)',
  '        echo "${FAKE_LABEL:-yaarian-phone-test}"',
  '        ;;',
  '      *\'.State.Running\'*\'.State.Health\'*)',
  '        running="${FAKE_RUNNING:-}"',
  '        if [[ -z "$running" && -f "$FAKE_STATE" && "$(cat "$FAKE_STATE")" == "running" ]]; then',
  '          running="true"',
  '        elif [[ -z "$running" ]]; then',
  '          running="false"',
  '        fi',
  '        health="${FAKE_HEALTH:-healthy}"',
  '        echo "$running $health"',
  '        ;;',
  '      *\'.State.Running\'*)',
  '        if [[ -n "${FAKE_RUNNING:-}" ]]; then',
  '          echo "$FAKE_RUNNING"',
  '        elif [[ -f "$FAKE_STATE" && "$(cat "$FAKE_STATE")" == "running" ]]; then',
  '          echo "true"',
  '        else',
  '          echo "false"',
  '        fi',
  '        ;;',
  '      *\'.Config.Env\'*)',
  '        echo "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"',
  '        if [[ -n "${FAKE_CONFIG_OVERRIDE:-}" ]]; then',
  '          echo "LIVEKIT_CONFIG=${FAKE_CONFIG_OVERRIDE}"',
  '        else',
  '          echo "LIVEKIT_CONFIG=${FAKE_EXPECTED_CONFIG}"',
  '        fi',
  '        echo "LEAK_TEST_KEY=${FAKE_DEV_KEY}: ${FAKE_DEV_SECRET}"',
  '        ;;',
  '      *)',
  '        echo "UNEXPECTED_INSPECT_FORMAT $fmt" >&2',
  '        exit 99',
  '        ;;',
  '    esac',
  '    ;;',
  '  port)',
  '    if [[ -n "${FAKE_PORTS_OVERRIDE:-}" ]]; then',
  '      printf \'%s\\n\' "$FAKE_PORTS_OVERRIDE"',
  '    else',
  '      printf \'%s\\n\' "$FAKE_EXPECTED_PORTS"',
  '    fi',
  '    ;;',
  '  logs)',
  '    if [[ -n "${FAKE_LOGS:-}" ]]; then',
  '      printf \'%s\\n\' "$FAKE_LOGS"',
  '    else',
  '      echo "livekit server started"',
  '    fi',
  '    ;;',
  '  stop)',
  '    echo "stopped" > "$FAKE_STATE"',
  '    ;;',
  '  *)',
  '    echo "UNEXPECTED_DOCKER_VERB $sub" >&2',
  '    exit 98',
  '    ;;',
  'esac',
].join("\n");

const NODE_PORT_STUB = [
  '#!/usr/bin/env bash',
  'set -euo pipefail',
  'if [[ "${1:-}" == "-e" ]]; then',
  '  port="${3:-}"',
  '  if [[ -n "${FAKE_TAKEN_PORT:-}" && "$port" == "$FAKE_TAKEN_PORT" ]]; then',
  '    exit 0',
  '  fi',
  '  exit 1',
  'fi',
  'exec /usr/bin/env node "$@"',
].join("\n");

let stubDir = "";
let traceFile = "";
let stateFile = "";
let savedIdFileContent: string | null = null;
let logsBefore = new Set<string>();

beforeEach(() => {
  stubDir = mkdtempSync(join(tmpdir(), "yaarian-lk-stub-"));
  traceFile = join(stubDir, "docker.trace");
  stateFile = join(stubDir, "state");
  writeFileSync(traceFile, "");
  writeFileSync(stateFile, "stopped");

  const dockerBin = join(stubDir, "docker");
  writeFileSync(dockerBin, DOCKER_STUB);
  chmodSync(dockerBin, 0o755);

  const nodeBin = join(stubDir, "node");
  writeFileSync(nodeBin, NODE_PORT_STUB);
  chmodSync(nodeBin, 0o755);

  savedIdFileContent = existsSync(idFile) ? readFileSync(idFile, "utf8") : null;
  if (existsSync(idFile)) rmSync(idFile, { force: true });
  logsBefore = new Set(existsSync(dataDir) ? readdirSync(dataDir) : []);
});

afterEach(() => {
  rmSync(stubDir, { recursive: true, force: true });
  if (existsSync(dataDir)) {
    for (const entry of readdirSync(dataDir)) {
      if (!logsBefore.has(entry) && entry.startsWith("phone-test-livekit-")) {
        rmSync(join(dataDir, entry), { force: true });
      }
    }
  }
  if (savedIdFileContent !== null) {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(idFile, savedIdFileContent);
  } else if (existsSync(idFile)) {
    rmSync(idFile, { force: true });
  }
});

function runScript(args: string[], extraEnv: Record<string, string> = {}) {
  const result = spawnSync("/bin/bash", [scriptPath, ...args], {
    encoding: "utf8",
    timeout: 15_000,
    cwd: stubDir,
    env: {
      NODE_ENV: "test",
      PATH: `${stubDir}:/usr/bin:/bin`,
      FAKE_TRACE: traceFile,
      FAKE_STATE: stateFile,
      FAKE_CID: FAKE_ID,
      FAKE_EXPECTED_CONFIG: EXPECTED_CONFIG,
      FAKE_EXPECTED_PORTS: EXPECTED_PORTS,
      FAKE_DEV_KEY: DEV_KEY,
      FAKE_DEV_SECRET: DEV_SECRET,
      ...extraEnv,
    } as NodeJS.ProcessEnv,
  });
  const output = `${result.stdout}${result.stderr}`;
  const trace = existsSync(traceFile)
    ? readFileSync(traceFile, "utf8").split("\n").filter(Boolean)
    : [];
  const verbs = trace.map((line) => line.split(" ")[1] ?? "");
  return { status: result.status, output, stdout: result.stdout, stderr: result.stderr, trace, verbs };
}

describe("scripts/phone-test-livekit.sh (T-039 S0)", () => {
  it("refuses unknown arguments", () => {
    const res = runScript(["bogus"]);
    expect(res.status).not.toBe(0);
    expect(res.output).toMatch(/usage/i);
    expect(res.output).not.toContain(DEV_KEY);
    expect(res.output).not.toContain(DEV_SECRET);
  });

  it("start launches, writes full ID under data/, checks, and uses only allowed docker verbs", () => {
    const res = runScript(["start"]);
    expect(res.status).toBe(0);
    expect(readFileSync(idFile, "utf8").trim()).toBe(FAKE_ID);
    expect(res.output).not.toContain(DEV_KEY);
    expect(res.output).not.toContain(DEV_SECRET);

    const allowedVerbs = new Set(["ps", "compose", "inspect", "port", "logs", "stop"]);
    for (const verb of res.verbs) {
      expect(allowedVerbs.has(verb)).toBe(true);
    }
    expect(res.trace.some((line) => /\b(rm|down|restart)\b/.test(line))).toBe(false);
    expect(res.trace.some((line) => line.includes("yaarian ") || line.endsWith("yaarian"))).toBe(false);
    expect(res.trace.some((line) => line.includes(`stop ${FAKE_ID}`))).toBe(false);
    expect(res.trace.some((line) => line.includes("compose -p yaarian-phone-test"))).toBe(true);
  });

  it("start refuses if a yaarian-phone-test container is already running", () => {
    const res = runScript(["start"], { FAKE_ALREADY_RUNNING: "1" });
    expect(res.status).not.toBe(0);
    expect(res.output).toMatch(/running/i);
    expect(res.output).toMatch(/nothing was changed/i);
    expect(res.verbs).not.toContain("compose");
  });

  it("start refuses when port 17880 or 17881 is taken and names the port", () => {
    for (const port of ["17880", "17881"]) {
      writeFileSync(traceFile, "");
      const res = runScript(["start"], { FAKE_TAKEN_PORT: port });
      expect(res.status).not.toBe(0);
      expect(res.output).toContain(port);
      expect(res.output).toMatch(/nothing was changed/i);
      expect(res.verbs).not.toContain("compose");
    }
  });

  it("check verifies noted ID, label, health, exact LIVEKIT_CONFIG, and exact loopback ports without printing secrets", () => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(idFile, `${FAKE_ID}\n`);
    writeFileSync(stateFile, "running");

    const ok = runScript(["check"]);
    expect(ok.status).toBe(0);
    expect(ok.output).not.toContain(DEV_KEY);
    expect(ok.output).not.toContain(DEV_SECRET);
    expect(ok.output).not.toContain("LEAK_TEST_KEY");
    expect(ok.trace.every((line) => !line.includes(OTHER_ID))).toBe(true);

    const badLabel = runScript(["check"], { FAKE_LABEL: "yaarian" });
    expect(badLabel.status).not.toBe(0);
    expect(badLabel.output).not.toContain(DEV_KEY);

    const unhealthy = runScript(["check"], { FAKE_HEALTH: "unhealthy" });
    expect(unhealthy.status).not.toBe(0);

    const badConfig = runScript(["check"], {
      FAKE_CONFIG_OVERRIDE: '{"rtc":{"tcp_port":7881,"force_tcp":true}}',
    });
    expect(badConfig.status).not.toBe(0);
    expect(badConfig.output).not.toContain(DEV_KEY);

    const badPort = runScript(["check"], {
      FAKE_PORTS_OVERRIDE: "7880/tcp -> 0.0.0.0:17880\n17881/tcp -> 127.0.0.1:17881",
    });
    expect(badPort.status).not.toBe(0);

    const extraPort = runScript(["check"], {
      FAKE_PORTS_OVERRIDE: `${EXPECTED_PORTS}\n7882/udp -> 127.0.0.1:17882`,
    });
    expect(extraPort.status).not.toBe(0);
  });

  it("stop refuses wrong project label and never stops that container", () => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(idFile, `${OTHER_ID}\n`);
    writeFileSync(stateFile, "running");

    const res = runScript(["stop"], { FAKE_LABEL: "yaarian" });
    expect(res.status).not.toBe(0);
    expect(res.output).toMatch(/label/i);
    expect(res.verbs).not.toContain("stop");
    expect(res.output).not.toContain(DEV_KEY);
  });

  it("stop warns only for token lines (access_token or eyJ...), not for devkey, and never prints matching lines", () => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(idFile, `${FAKE_ID}\n`);
    writeFileSync(stateFile, "running");

    const devKeyOnly = runScript(["stop"], { FAKE_LOGS: 'started\n{"apiKey": "devkey"}\nready\n' });
    expect(devKeyOnly.status).toBe(0);
    expect(devKeyOnly.output).not.toMatch(/do not share this file/i);
    expect(devKeyOnly.output).toMatch(/\b0\b/);
    expect(devKeyOnly.output).not.toContain(DEV_KEY);

    writeFileSync(stateFile, "running");
    const fakeBareJwt = "eyJhbGciOiJIUzI1NiJ9.inventedpayload";
    const bareJwt = runScript(["stop"], { FAKE_LOGS: `started\n${fakeBareJwt}\nready\n` });
    expect(bareJwt.status).toBe(0);
    expect(bareJwt.output).toMatch(/do not share this file/i);
    expect(bareJwt.output).toMatch(/\b1\b/);
    expect(bareJwt.output).not.toContain(fakeBareJwt);
    expect(bareJwt.output).not.toContain("eyJ");

    writeFileSync(stateFile, "running");
    const accessTok = runScript(["stop"], { FAKE_LOGS: "started\naccess_token=invented1234\nready\n" });
    expect(accessTok.status).toBe(0);
    expect(accessTok.output).toMatch(/do not share this file/i);
    expect(accessTok.output).toMatch(/\b1\b/);
    expect(accessTok.output).not.toContain("access_token=invented1234");
  });

  it("stop saves log under data/, flags tokens, stops noted ID once, and second stop exits 0", () => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(idFile, `${FAKE_ID}\n`);
    writeFileSync(stateFile, "running");

    const first = runScript(["stop"], { FAKE_LOGS: "started\naccess_token=invented\nready\n" });
    expect(first.status).toBe(0);
    expect(first.output).toMatch(/do not share this file/i);
    expect(first.output).not.toContain("access_token=invented");
    expect(first.output).not.toContain(DEV_KEY);
    expect(first.trace.some((line) => line === `DOCKER stop ${FAKE_ID}`)).toBe(true);
    expect(first.verbs).not.toContain("rm");
    expect(first.verbs).not.toContain("down");

    const second = runScript(["stop"]);
    expect(second.status).toBe(0);
    expect(second.output).toMatch(/nothing runs/i);
  });

  it("stop reports 0 matching lines cleanly when log has no token or dev key", () => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(idFile, `${FAKE_ID}\n`);
    writeFileSync(stateFile, "running");

    const res = runScript(["stop"], { FAKE_LOGS: "server started\nall good\n" });
    expect(res.status).toBe(0);
    expect(res.output).not.toMatch(/do not share this file/i);
    expect(res.output).toMatch(/0/);
  });
});

describe("infra/docker-compose.phone-test.yml (T-039 S0)", () => {
  it("matches the base compose LiveKit image and publishes only loopback 17880 and 17881", () => {
    const baseText = readFileSync(baseComposePath, "utf8");
    const phoneText = readFileSync(phoneComposePath, "utf8");
    const baseImage = /image:\s*(livekit\/livekit-server:\S+)/.exec(baseText)?.[1];
    const phoneImage = /image:\s*(livekit\/livekit-server:\S+)/.exec(phoneText)?.[1];
    expect(baseImage).toBeTruthy();
    expect(phoneImage).toBe(baseImage);

    const res = spawnSync(
      "docker",
      ["compose", "-p", "yaarian-phone-test", "-f", phoneComposePath, "config", "--format", "json"],
      { encoding: "utf8", timeout: 15_000 },
    );
    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.stdout) as {
      name: string;
      services: Record<string, { ports: Array<{ host_ip: string; published: string; target: number; protocol: string }> }>;
    };
    expect(parsed.name).toBe("yaarian-phone-test");
    expect(Object.keys(parsed.services)).toEqual(["livekit"]);
    expect(parsed.services.livekit?.ports).toEqual([
      { host_ip: "127.0.0.1", published: "17880", target: 7880, protocol: "tcp", mode: "ingress" },
      { host_ip: "127.0.0.1", published: "17881", target: 17881, protocol: "tcp", mode: "ingress" },
    ]);
  });
});

describe("taken-over e2e-media-tcp.test.ts (T-039 S0)", () => {
  it("passes via tsx --test", () => {
    const tsxBin = join(yaarianDir, "node_modules", ".bin", "tsx");
    const res = spawnSync(tsxBin, ["--test", join(yaarianDir, "scripts", "e2e-media-tcp.test.ts")], {
      encoding: "utf8",
      cwd: yaarianDir,
      timeout: 30_000,
    });
    expect(res.status).toBe(0);
  });
});
