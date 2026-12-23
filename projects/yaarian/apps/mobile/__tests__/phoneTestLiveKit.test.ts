import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Tests for T-039 S0:
 * - Runs a COPY of scripts/phone-test-livekit.sh and infra/docker-compose.phone-test.yml
 *   inside a temp folder (never touches the repo's real data/ folder; F-T-039-145).
 * - Uses a stateful docker double on PATH that honours ps filters, targets, and compose flags,
 *   and asserts the COMPLETE docker trace for start, check, and stop (F-T-039-143).
 * - Covers F-T-039-141, 142, 143, 144, 145, 146, 147.
 * - Checks infra/docker-compose.phone-test.yml via `docker compose config` (image, ports,
 *   LIVEKIT_CONFIG, and command).
 * - Runs taken-over scripts/e2e-media-tcp.test.ts via tsx --test.
 */

const yaarianDir = join(__dirname, "..", "..", "..");
const realScriptPath = join(yaarianDir, "scripts", "phone-test-livekit.sh");
const baseComposePath = join(yaarianDir, "infra", "docker-compose.yml");
const realPhoneComposePath = join(yaarianDir, "infra", "docker-compose.phone-test.yml");

const FAKE_ID = "a".repeat(64);
const OTHER_ID = "b".repeat(64);
const DEV_KEY = "devkey";
const DEV_SECRET = "secret"; // pragma: allowlist secret
const EXPECTED_CONFIG =
  '{"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}';
const EXPECTED_COMMAND = ["--dev", "--bind", "0.0.0.0", "--node-ip", "127.0.0.1", "--keys", `${DEV_KEY}: ${DEV_SECRET}`];
const EXPECTED_PORTS = "7880/tcp -> 127.0.0.1:17880\n17881/tcp -> 127.0.0.1:17881";
const EXPECTED_STARTED_AT = "2026-12-23T05:30:00Z";
const PROJECT = "yaarian-phone-test";

const FMT_PROJECT = '{{index .Config.Labels "com.docker.compose.project"}}';
const FMT_SERVICE = '{{index .Config.Labels "com.docker.compose.service"}}';
const FMT_STATE = "{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}";
const FMT_ENV = "{{range .Config.Env}}{{println .}}{{end}}";
const FMT_STARTED = "{{.State.StartedAt}}";

// Stateful docker double: each container is a file $FAKE_DIR/c/<id>.
const DOCKER_STUB = [
  "#!/usr/bin/env bash",
  "set -euo pipefail",
  'echo "docker $*" >> "$FAKE_DIR/trace"',
  'sub="${1:-}"; shift || true',
  'load() { [[ -f "$FAKE_DIR/c/$1" ]] || { echo "Error: No such object: $1" >&2; exit 1; }; . "$FAKE_DIR/c/$1"; }',
  'save() { printf "project=%s\\nservice=%s\\nrunning=%s\\nhealth=%s\\nconfig=%q\\nports=%q\\nstarted=%s\\n" "$project" "$service" "$running" "$health" "$config" "$ports" "$started" > "$FAKE_DIR/c/$1"; }',
  'case "$sub" in',
  "  ps)",
  '    if [[ -n "${FAKE_FORCE_PS_ID:-}" ]]; then echo "$FAKE_FORCE_PS_ID"; exit 0; fi',
  '    wantp=""; wants=""',
  '    for a in "$@"; do',
  '      case "$a" in *compose.project=*) wantp="${a##*=}" ;; *compose.service=*) wants="${a##*=}" ;; esac',
  "    done",
  '    for f in "$FAKE_DIR"/c/*; do',
  '      [[ -e "$f" ]] || continue',
  '      . "$f"',
  '      [[ "${FAKE_PS_INCLUDE_STOPPED:-}" == 1 || "$running" == true ]] || continue',
  '      [[ -z "$wantp" || "$project" == "$wantp" ]] || continue',
  '      [[ -z "$wants" || "$service" == "$wants" ]] || continue',
  '      basename "$f"',
  "    done",
  "    ;;",
  "  compose)",
  '    if [[ "${FAKE_UP_FAIL:-}" == 1 ]]; then',
  '      echo "compose up failed" >&2; exit 1',
  "    fi",
  '    project="${FAKE_NEW_PROJECT:-yaarian-phone-test}"',
  '    service="${FAKE_NEW_SERVICE:-livekit}"',
  "    running=true",
  '    health="${FAKE_HEALTH:-healthy}"',
  '    config="${FAKE_CONFIG_OVERRIDE:-$FAKE_EXPECTED_CONFIG}"',
  '    ports="${FAKE_PORTS_OVERRIDE:-$FAKE_EXPECTED_PORTS}"',
  '    started="$FAKE_STARTED_AT"',
  '    save "$FAKE_CID"',
  '    if [[ "${FAKE_CTRL_C:-}" == 1 ]]; then kill -INT 0; /bin/sleep 1; fi',
  '    if [[ "$health" != healthy ]]; then',
  '      echo "container unhealthy or timed out" >&2; exit 1',
  "    fi",
  "    ;;",
  "  inspect)",
  '    fmt="${2:-}"; target="${3:-}"; load "$target"',
  '    case "$fmt" in',
  '      *compose.project*) echo "$project" ;;',
  '      *compose.service*) echo "$service" ;;',
  '      *State.Health*) echo "$running $health" ;;',
  '      *State.Running*) echo "$running" ;;',
  '      *State.StartedAt*) echo "$started" ;;',
  '      *Config.Env*)',
  '        echo "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"',
  '        echo "LIVEKIT_CONFIG=$config"',
  '        echo "LEAK_TEST_KEY=${FAKE_DEV_KEY}: ${FAKE_DEV_SECRET}"',
  "        ;;",
  '      *) echo "UNEXPECTED_INSPECT_FORMAT $fmt" >&2; exit 99 ;;',
  "    esac",
  "    ;;",
  "  port)",
  '    load "${1:-}"',
  '    printf "%s\\n" "$ports"',
  "    ;;",
  "  logs)",
  '    if [[ "${FAKE_LOGS_FAIL:-}" == 1 ]]; then echo "logs failed" >&2; exit 1; fi',
  '    target="${!#}"',
  '    load "$target"',
  '    printf "%s\\n" "${FAKE_LOGS:-livekit server started}"',
  "    ;;",
  "  stop)",
  '    load "${1:-}"',
  "    running=false",
  '    save "${1:-}"',
  "    ;;",
  '  *) echo "UNEXPECTED_DOCKER_VERB $sub" >&2; exit 98 ;;',
  "esac",
].join("\n");

const NODE_PORT_STUB = [
  "#!/usr/bin/env bash",
  "set -euo pipefail",
  'if [[ "${1:-}" == "-e" ]]; then',
  '  port="${3:-}"',
  '  if [[ -n "${FAKE_TAKEN_PORT:-}" && "$port" == "$FAKE_TAKEN_PORT" ]]; then exit 0; fi',
  "  exit 1",
  "fi",
  'exec /usr/bin/env node "$@"',
].join("\n");

interface Sandbox {
  root: string;
  yaarian: string;
  script: string;
  compose: string;
  dataDir: string;
  idFile: string;
  fakeDir: string;
  traceFile: string;
  binDir: string;
}

let box: Sandbox;

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), "yaarian-lk-test-"));
  const yaarian = join(root, "y");
  const scriptsDir = join(yaarian, "scripts");
  const infraDir = join(yaarian, "infra");
  const dataDir = join(yaarian, "data");
  const fakeDir = join(root, "fake");
  const binDir = join(root, "bin");
  mkdirSync(scriptsDir, { recursive: true });
  mkdirSync(infraDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(join(fakeDir, "c"), { recursive: true });
  mkdirSync(binDir, { recursive: true });

  const script = join(scriptsDir, "phone-test-livekit.sh");
  const compose = join(infraDir, "docker-compose.phone-test.yml");
  copyFileSync(realScriptPath, script);
  chmodSync(script, 0o755);
  copyFileSync(realPhoneComposePath, compose);

  const dockerBin = join(binDir, "docker");
  writeFileSync(dockerBin, DOCKER_STUB);
  chmodSync(dockerBin, 0o755);
  const nodeBin = join(binDir, "node");
  writeFileSync(nodeBin, NODE_PORT_STUB);
  chmodSync(nodeBin, 0o755);

  const traceFile = join(fakeDir, "trace");
  writeFileSync(traceFile, "");

  box = { root, yaarian, script, compose, dataDir, idFile: join(dataDir, "phone-test-livekit.id"), fakeDir, traceFile, binDir };
});

afterEach(() => {
  rmSync(box.root, { recursive: true, force: true });
});

function putContainer(
  id: string,
  opts: Partial<{ project: string; service: string; running: boolean; health: string; config: string; ports: string; started: string }> = {},
) {
  const lines = [
    `project=${opts.project ?? PROJECT}`,
    `service=${opts.service ?? "livekit"}`,
    `running=${opts.running ?? true}`,
    `health=${opts.health ?? "healthy"}`,
    `config='${(opts.config ?? EXPECTED_CONFIG).replaceAll("'", "'\\''")}'`,
    `ports=$'${(opts.ports ?? EXPECTED_PORTS).replaceAll("\n", "\\n")}'`,
    `started=${opts.started ?? EXPECTED_STARTED_AT}`,
  ];
  writeFileSync(join(box.fakeDir, "c", id), `${lines.join("\n")}\n`);
}

function readContainerRunning(id: string): boolean {
  const text = readFileSync(join(box.fakeDir, "c", id), "utf8");
  return text.includes("running=true");
}

function runScript(args: string[], extraEnv: Record<string, string> = {}) {
  writeFileSync(box.traceFile, "");
  const result = spawnSync("/bin/bash", [box.script, ...args], {
    encoding: "utf8",
    timeout: 15_000,
    cwd: box.root,
    env: {
      NODE_ENV: "test",
      PATH: `${box.binDir}:/usr/bin:/bin`,
      FAKE_DIR: box.fakeDir,
      FAKE_CID: FAKE_ID,
      FAKE_EXPECTED_CONFIG: EXPECTED_CONFIG,
      FAKE_EXPECTED_PORTS: EXPECTED_PORTS,
      FAKE_STARTED_AT: EXPECTED_STARTED_AT,
      FAKE_DEV_KEY: DEV_KEY,
      FAKE_DEV_SECRET: DEV_SECRET,
      ...extraEnv,
    } as NodeJS.ProcessEnv,
  });
  const output = `${result.stdout}${result.stderr}`;
  const trace = existsSync(box.traceFile)
    ? readFileSync(box.traceFile, "utf8").split("\n").filter(Boolean)
    : [];
  return { status: result.status, output, stdout: result.stdout, stderr: result.stderr, trace };
}

function checkTraceFor(id: string): string[] {
  return [
    `docker inspect --format ${FMT_PROJECT} ${id}`,
    `docker inspect --format ${FMT_SERVICE} ${id}`,
    `docker inspect --format ${FMT_STATE} ${id}`,
    `docker inspect --format ${FMT_ENV} ${id}`,
    `docker port ${id}`,
  ];
}

const psProject = `docker ps --no-trunc -q --filter label=com.docker.compose.project=${PROJECT}`;
const psProjectService = `${psProject} --filter label=com.docker.compose.service=livekit`;

describe("scripts/phone-test-livekit.sh (T-039 S0)", () => {
  it("refuses unknown arguments without printing secrets", () => {
    const res = runScript(["bogus"]);
    expect(res.status).not.toBe(0);
    expect(res.output).toMatch(/usage/i);
    expect(res.output).not.toContain(DEV_KEY);
    expect(res.output).not.toContain(DEV_SECRET);
    expect(res.trace).toEqual([]);
  });

  it("start launches with exact docker trace, writes full ID, and runs check", () => {
    const res = runScript(["start"]);
    expect(res.status).toBe(0);
    expect(readFileSync(box.idFile, "utf8").trim()).toBe(FAKE_ID);
    expect(res.output).not.toContain(DEV_KEY);
    expect(res.output).not.toContain(DEV_SECRET);
    expect(res.output).not.toContain("LEAK_TEST_KEY");
    expect(res.trace).toEqual([
      psProject,
      `docker compose -p ${PROJECT} -f ${box.compose} up -d --no-deps --no-recreate --remove-orphans=false --wait --wait-timeout 60 livekit`,
      psProjectService,
      ...checkTraceFor(FAKE_ID),
    ]);
  });

  it("start on already-running healthy valid container exits 0 without compose up (repeat is harmless)", () => {
    putContainer(FAKE_ID);
    const res = runScript(["start"]);
    expect(res.status).toBe(0);
    expect(res.output).toMatch(/already running/i);
    expect(readFileSync(box.idFile, "utf8").trim()).toBe(FAKE_ID);
    expect(res.trace).toEqual([psProject, ...checkTraceFor(FAKE_ID)]);
  });

  it("start refuses unhealthy or wrong-config running container, names short ID, and mentions a person decides", () => {
    putContainer(FAKE_ID, { health: "unhealthy" });
    const badHealth = runScript(["start"]);
    expect(badHealth.status).not.toBe(0);
    expect(badHealth.output).toContain(FAKE_ID.slice(0, 12));

    putContainer(FAKE_ID, { config: '{"rtc":{"tcp_port":7881,"force_tcp":true}}' });
    const badCfg = runScript(["start"]);
    expect(badCfg.status).not.toBe(0);
    expect(badCfg.output).toContain(FAKE_ID.slice(0, 12));
    expect(badCfg.output).toMatch(/person|old configuration/i);
  });

  it("start fails on unhealthy/failed compose up", () => {
    const failed = runScript(["start"], { FAKE_UP_FAIL: "1" });
    expect(failed.status).not.toBe(0);
    expect(existsSync(box.idFile)).toBe(false);

    const unhealthy = runScript(["start"], { FAKE_HEALTH: "unhealthy" });
    expect(unhealthy.status).not.toBe(0);
  });

  it("start refuses when port 17880 or 17881 is taken and names the port", () => {
    for (const port of ["17880", "17881"]) {
      const res = runScript(["start"], { FAKE_TAKEN_PORT: port });
      expect(res.status).not.toBe(0);
      expect(res.output).toContain(port);
      expect(res.output).toMatch(/nothing was changed/i);
      expect(res.trace).toEqual([psProject]);
    }
  });

  it("F-T-039-141/142: stop and check ask docker first, never falsely claim Nothing runs, and adopt a valid running container", () => {
    // Missing ID file (second worktree / Ctrl-C)
    putContainer(FAKE_ID);
    const chkMissing = runScript(["check"]);
    expect(chkMissing.status).toBe(0);
    expect(readFileSync(box.idFile, "utf8").trim()).toBe(FAKE_ID);

    rmSync(box.idFile, { force: true });
    const stopMissing = runScript(["stop"]);
    expect(stopMissing.status).toBe(0);
    expect(stopMissing.output).not.toMatch(/nothing runs/i);
    expect(readContainerRunning(FAKE_ID)).toBe(false);

    // Malformed ID file while container runs
    putContainer(FAKE_ID);
    writeFileSync(box.idFile, `${FAKE_ID.slice(0, 12)}\n`);
    const stopBadId = runScript(["stop"]);
    expect(stopBadId.status).toBe(0);
    expect(stopBadId.output).not.toMatch(/nothing runs/i);
    expect(readContainerRunning(FAKE_ID)).toBe(false);

    // Invalid running container (wrong service label) with missing ID file: refuse non-zero and name short ID
    rmSync(box.idFile, { force: true });
    putContainer(FAKE_ID, { service: "other" });
    const badSvc = runScript(["stop"]);
    expect(badSvc.status).not.toBe(0);
    expect(badSvc.output).toContain(FAKE_ID.slice(0, 12));
    expect(readContainerRunning(FAKE_ID)).toBe(true);

    // More than one running container with project label: refuse non-zero
    putContainer(FAKE_ID);
    putContainer(OTHER_ID);
    const twoRunning = runScript(["stop"]);
    expect(twoRunning.status).not.toBe(0);
    expect(readContainerRunning(FAKE_ID)).toBe(true);
    expect(readContainerRunning(OTHER_ID)).toBe(true);
  });

  it("check verifies label, service, health, exact LIVEKIT_CONFIG, and exact loopback ports with exact docker trace", () => {
    putContainer(FAKE_ID);
    writeFileSync(box.idFile, `${FAKE_ID}\n`);

    const ok = runScript(["check"]);
    expect(ok.status).toBe(0);
    expect(ok.output).not.toContain(DEV_KEY);
    expect(ok.output).not.toContain(DEV_SECRET);
    expect(ok.output).not.toContain("LEAK_TEST_KEY");
    expect(ok.trace).toEqual([psProject, ...checkTraceFor(FAKE_ID)]);

    for (const [label, opts, extraEnv] of [
      ["stopped", { running: false }, { FAKE_PS_INCLUDE_STOPPED: "1" }],
      ["unhealthy", { health: "unhealthy" }, {}],
      ["wrong service", { service: "other" }, {}],
      ["partial config", { config: '{"rtc":{"tcp_port":17881,"force_tcp":true}}' }, {}],
      ["0.0.0.0 port", { ports: "7880/tcp -> 0.0.0.0:17880\n17881/tcp -> 127.0.0.1:17881" }, {}],
      ["extra udp port", { ports: `${EXPECTED_PORTS}\n7882/udp -> 127.0.0.1:17882` }, {}],
    ] as const) {
      putContainer(FAKE_ID, opts);
      const res = runScript(["check"], extraEnv as Record<string, string>);
      expect({ label, status: res.status }).toEqual({ label, status: 1 });
      expect(res.output).not.toContain(DEV_KEY);
    }

    const badPsId = runScript(["check"], { FAKE_FORCE_PS_ID: FAKE_ID.slice(0, 12) });
    expect(badPsId.status).not.toBe(0);
    expect(badPsId.output).toMatch(/format/i);
  });

  it("stop saves log with mode 0600 using --since StartedAt, always warns about network/device details, counts tokens only, and has exact docker trace", () => {
    putContainer(FAKE_ID);
    writeFileSync(box.idFile, `${FAKE_ID}\n`);

    const res = runScript(["stop"], { FAKE_LOGS: 'started\n{"apiKey": "devkey"}\nready\n' });
    expect(res.status).toBe(0);
    expect(res.output).toMatch(/do not share this file: it holds network addresses and device details/i);
    expect(res.output).toMatch(/0 line\(s\) matching a token/i);
    expect(res.output).not.toContain(DEV_KEY);
    expect(res.trace).toEqual([
      psProject,
      ...checkTraceFor(FAKE_ID),
      `docker inspect --format ${FMT_STARTED} ${FAKE_ID}`,
      `docker logs --since ${EXPECTED_STARTED_AT} ${FAKE_ID}`,
      `docker stop ${FAKE_ID}`,
    ]);
    const match = /Saved log: (\S+)/.exec(res.output);
    expect(match?.[1]).toBeTruthy();
    expect(statSync(match![1]!).mode & 0o777).toBe(0o600);

    // Second stop asks docker first and reports Nothing runs, exit 0
    const second = runScript(["stop"]);
    expect(second.status).toBe(0);
    expect(second.output).toMatch(/nothing runs/i);
    expect(second.trace).toEqual([psProject]);
  });

  it("stop warns with token count on access_token and bare eyJ..., never prints token, and refuses if logs fail", () => {
    putContainer(FAKE_ID);
    const fakeBareJwt = "eyJhbGciOiJIUzI1NiJ9.inventedpayload";
    const bareJwt = runScript(["stop"], { FAKE_LOGS: `started\n${fakeBareJwt}\nready\n` });
    expect(bareJwt.status).toBe(0);
    expect(bareJwt.output).toMatch(/WARNING.*1 line\(s\) matching a token/i);
    expect(bareJwt.output).not.toContain(fakeBareJwt);
    expect(bareJwt.output).not.toContain("eyJ");

    putContainer(FAKE_ID);
    const accessTok = runScript(["stop"], { FAKE_LOGS: "started\naccess_token=invented1234\nready\n" });
    expect(accessTok.status).toBe(0);
    expect(accessTok.output).toMatch(/WARNING.*1 line\(s\) matching a token/i);
    expect(accessTok.output).not.toContain("access_token=invented1234");

    putContainer(FAKE_ID);
    const failLogs = runScript(["stop"], { FAKE_LOGS_FAIL: "1" });
    expect(failLogs.status).not.toBe(0);
    expect(readContainerRunning(FAKE_ID)).toBe(true);
    expect(failLogs.trace.some((line) => line.startsWith("docker stop"))).toBe(false);
  });
});

describe("infra/docker-compose.phone-test.yml (T-039 S0)", () => {
  it("matches base image, expected LIVEKIT_CONFIG, command, and loopback-only ports 17880 and 17881", () => {
    const baseText = readFileSync(baseComposePath, "utf8");
    const phoneText = readFileSync(realPhoneComposePath, "utf8");
    const baseImage = /image:\s*(livekit\/livekit-server:\S+)/.exec(baseText)?.[1];
    const phoneImage = /image:\s*(livekit\/livekit-server:\S+)/.exec(phoneText)?.[1];
    expect(baseImage).toBeTruthy();
    expect(phoneImage).toBe(baseImage);

    const res = spawnSync(
      "docker",
      ["compose", "-p", PROJECT, "-f", realPhoneComposePath, "config", "--format", "json"],
      { encoding: "utf8", timeout: 15_000 },
    );
    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.stdout) as {
      name: string;
      services: Record<
        string,
        {
          environment?: Record<string, string>;
          command?: string[];
          ports: Array<{ host_ip: string; published: string; target: number; protocol: string; mode: string }>;
        }
      >;
    };
    expect(parsed.name).toBe(PROJECT);
    expect(Object.keys(parsed.services)).toEqual(["livekit"]);
    const lk = parsed.services.livekit!;
    expect(lk.environment?.LIVEKIT_CONFIG).toBe(EXPECTED_CONFIG);
    expect(lk.command).toEqual(EXPECTED_COMMAND);
    expect(lk.ports).toEqual([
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
