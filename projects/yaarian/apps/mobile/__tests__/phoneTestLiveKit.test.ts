import { spawn, spawnSync } from "node:child_process";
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
 * - Uses a stateful docker double on PATH that honours ps filters, targets, compose flags,
 *   JSON inspect output, and injected verb failures, and asserts the COMPLETE docker trace.
 * - Covers F-T-039-141..147, 161..167, 221..223, 225..228, 241, 242.
 * - Checks infra/docker-compose.phone-test.yml via `docker compose config`.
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
const EXPECTED_IMAGE = "livekit/livekit-server:v1.14.1";
const EXPECTED_CONFIG =
  '{"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}';
const EXPECTED_COMMAND = ["--dev", "--bind", "0.0.0.0", "--node-ip", "127.0.0.1", "--keys", `${DEV_KEY}: ${DEV_SECRET}`];
const EXPECTED_PORTS = "7880/tcp -> 127.0.0.1:17880\n17881/tcp -> 127.0.0.1:17881";
const EXPECTED_STARTED_AT = "2026-12-23T05:30:00Z";
const PROJECT = "yaarian-phone-test";

const FMT_PROJECT = '{{json (index .Config.Labels "com.docker.compose.project")}}';
const FMT_SERVICE = '{{json (index .Config.Labels "com.docker.compose.service")}}';
const FMT_IMAGE = "{{json .Config.Image}}";
const FMT_ENV = "{{json .Config.Env}}";
const FMT_STARTED = "{{json .State.StartedAt}}";
const STATE_FMT = '{{if .State.Health}}{{printf "%t %s" .State.Running .State.Health.Status | json}}{{else}}{{printf "%t none" .State.Running | json}}{{end}}';

const DOCKER_STUB = [
  "#!/usr/bin/env bash",
  "set -euo pipefail",
  'echo "docker $*" >> "$FAKE_DIR/trace"',
  'sub="${1:-}"; shift || true',
  'if [[ "${FAKE_FAIL:-}" == "$sub" ]]; then',
  '  if [[ -n "${FAKE_FAIL_STDOUT:-}" ]]; then printf "%s\\n" "$FAKE_FAIL_STDOUT"; fi',
  '  echo "docker does not answer" >&2; exit 1',
  "fi",
  'load() { [[ -f "$FAKE_DIR/c/$1" ]] || { echo "Error: No such object: $1" >&2; exit 1; }; . "$FAKE_DIR/c/$1"; }',
  'save() { printf "project=%q\\nservice=%q\\nimage=%q\\nrunning=%s\\nhealth=%s\\nconfig=%q\\nports=%q\\nstarted=%s\\n" "$project" "$service" "$image" "$running" "$health" "$config" "$ports" "$started" > "$FAKE_DIR/c/$1"; }',
  'json_str() { node -e "console.log(JSON.stringify(process.argv[1]))" "$1"; }',
  'json_env() { node -e "console.log(JSON.stringify(process.argv.slice(1)))" "$@"; }',
  'case "$sub" in',
  "  ps)",
  '    if [[ -n "${FAKE_FORCE_PS_ID:-}" ]]; then echo "$FAKE_FORCE_PS_ID"; exit "${FAKE_FORCE_PS_EXIT:-0}"; fi',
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
  '    if [[ -n "${FAKE_COMPOSE_STARTED_FILE:-}" ]]; then echo "$$" > "$FAKE_COMPOSE_STARTED_FILE"; fi',
  '    if [[ -n "${FAKE_COMPOSE_DELAY:-}" ]]; then sleep "$FAKE_COMPOSE_DELAY"; fi',
  '    if [[ "${FAKE_UP_FAIL:-}" == 1 ]]; then echo "compose up failed" >&2; exit 1; fi',
  '    project="${FAKE_NEW_PROJECT:-yaarian-phone-test}"',
  '    service="${FAKE_NEW_SERVICE:-livekit}"',
  '    image="${FAKE_NEW_IMAGE:-$FAKE_EXPECTED_IMAGE}"',
  "    running=true",
  '    health="${FAKE_HEALTH:-healthy}"',
  '    config="${FAKE_CONFIG_OVERRIDE:-$FAKE_EXPECTED_CONFIG}"',
  '    ports="${FAKE_PORTS_OVERRIDE:-$FAKE_EXPECTED_PORTS}"',
  '    started="$FAKE_STARTED_AT"',
  '    save "$FAKE_CID"',
  '    if [[ "$health" != healthy ]]; then echo "container unhealthy or timed out" >&2; exit 1; fi',
  "    ;;",
  "  inspect)",
  '    fmt="${2:-}"; target="${3:-}"; load "$target"',
  '    case "$fmt" in',
  '      *compose.project*) json_str "$project" ;;',
  '      *compose.service*) json_str "$service" ;;',
  '      *Config.Image*) json_str "$image" ;;',
  '      *State.Health*) json_str "$running $health" ;;',
  '      *State.StartedAt*) json_str "$started" ;;',
  '      *Config.Env*)',
  '        if [[ -n "${FAKE_BAD_ENV_JSON:-}" ]]; then printf "%s\\n" "$FAKE_BAD_ENV_JSON";',
  '        elif [[ -n "${FAKE_EXTRA_CONFIG_ENV:-}" ]]; then',
  '          json_env "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" "LIVEKIT_CONFIG=$config" "LIVEKIT_CONFIG=$FAKE_EXTRA_CONFIG_ENV" "LEAK_TEST_KEY=${FAKE_DEV_KEY}: ${FAKE_DEV_SECRET}"',
  "        else",
  '          json_env "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" "LIVEKIT_CONFIG=$config" "LEAK_TEST_KEY=${FAKE_DEV_KEY}: ${FAKE_DEV_SECRET}"',
  "        fi",
  "        ;;",
  '      *) echo "UNEXPECTED_INSPECT_FORMAT $fmt" >&2; exit 99 ;;',
  "    esac",
  '    if [[ "${FAKE_FAIL_INSPECT_WITH_RIGHT_VALUE:-}" == 1 ]]; then exit 1; fi',
  "    ;;",
  "  port)",
  '    load "${1:-}"',
  '    printf "%s\\n" "$ports"',
  "    ;;",
  "  logs)",
  '    target="${!#}"',
  '    load "$target"',
  '    if [[ "${FAKE_PARTIAL_LOGS:-}" == 1 ]]; then echo "partial line"; exit 1; fi',
  '    printf "%s\\n" "${FAKE_LOGS:-livekit server started}"',
  "    ;;",
  "  stop)",
  '    load "${1:-}"',
  '    running=false',
  '    save "${1:-}"',
  "    ;;",
  '  *) echo "UNEXPECTED_DOCKER_VERB $sub" >&2; exit 98 ;;',
  "esac",
].join("\n");

// Distinct port-probe exit codes: 10 = free, 11 = taken (F-T-039-226).
const NODE_PORT_STUB = [
  "#!/usr/bin/env bash",
  "set -euo pipefail",
  'if [[ "${1:-}" == "-e" && "${2:-}" == *createServer* ]]; then',
  '  port="${3:-}"',
  '  if [[ -n "${FAKE_PORT_PROBE_EXIT:-}" ]]; then exit "$FAKE_PORT_PROBE_EXIT"; fi',
  '  if [[ -n "${FAKE_TAKEN_PORT:-}" && "$port" == "$FAKE_TAKEN_PORT" ]]; then exit 11; fi',
  "  exit 10",
  "fi",
  `exec "${process.execPath}" "$@"`,
].join("\n");

interface Sandbox {
  root: string;
  yaarian: string;
  script: string;
  compose: string;
  dataDir: string;
  fakeDir: string;
  traceFile: string;
  lockFile: string;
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
  const lockFile = join(root, "phone-test.lock");

  box = { root, yaarian, script, compose, dataDir, fakeDir, traceFile, lockFile, binDir };
});

afterEach(() => {
  rmSync(box.root, { recursive: true, force: true });
});

function bashQuote(value: string): string {
  return `$'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'").replaceAll("\n", "\\n")}'`;
}

function putContainer(
  id: string,
  opts: Partial<{
    project: string;
    service: string;
    image: string;
    running: boolean;
    health: string;
    config: string;
    ports: string;
    started: string;
  }> = {},
) {
  const lines = [
    `project=${bashQuote(opts.project ?? PROJECT)}`,
    `service=${bashQuote(opts.service ?? "livekit")}`,
    `image=${bashQuote(opts.image ?? EXPECTED_IMAGE)}`,
    `running=${opts.running ?? true}`,
    `health=${opts.health ?? "healthy"}`,
    `config=${bashQuote(opts.config ?? EXPECTED_CONFIG)}`,
    `ports=${bashQuote(opts.ports ?? EXPECTED_PORTS)}`,
    `started=${opts.started ?? EXPECTED_STARTED_AT}`,
  ];
  writeFileSync(join(box.fakeDir, "c", id), `${lines.join("\n")}\n`);
}

function readContainerRunning(id: string): boolean {
  return readFileSync(join(box.fakeDir, "c", id), "utf8").includes("running=true");
}

function childEnv(extraEnv: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    PATH: `${box.binDir}:/usr/bin:/bin`,
    PHONE_TEST_LOCK_FILE: box.lockFile,
    FAKE_DIR: box.fakeDir,
    FAKE_CID: FAKE_ID,
    FAKE_EXPECTED_IMAGE: EXPECTED_IMAGE,
    FAKE_EXPECTED_CONFIG: EXPECTED_CONFIG,
    FAKE_EXPECTED_PORTS: EXPECTED_PORTS,
    FAKE_STARTED_AT: EXPECTED_STARTED_AT,
    FAKE_DEV_KEY: DEV_KEY,
    FAKE_DEV_SECRET: DEV_SECRET,
    ...extraEnv,
  } as NodeJS.ProcessEnv;
}

function runScript(args: string[], extraEnv: Record<string, string> = {}) {
  writeFileSync(box.traceFile, "");
  const result = spawnSync("/bin/bash", [box.script, ...args], {
    encoding: "utf8",
    timeout: 15_000,
    cwd: box.root,
    env: childEnv(extraEnv),
  });
  const output = `${result.stdout}${result.stderr}`;
  const trace = existsSync(box.traceFile)
    ? readFileSync(box.traceFile, "utf8").split("\n").filter(Boolean)
    : [];
  return { status: result.status, output, stdout: result.stdout, stderr: result.stderr, trace };
}

function labelsTraceFor(id: string): string[] {
  return [
    `docker inspect --format ${FMT_PROJECT} ${id}`,
    `docker inspect --format ${FMT_SERVICE} ${id}`,
  ];
}

function checkTraceFor(id: string): string[] {
  return [
    ...labelsTraceFor(id),
    `docker inspect --format ${FMT_IMAGE} ${id}`,
    `docker inspect --format ${STATE_FMT} ${id}`,
    `docker inspect --format ${FMT_ENV} ${id}`,
    `docker port ${id}`,
  ];
}

const psProject = `docker ps --no-trunc -q --filter label=com.docker.compose.project=${PROJECT}`;
const psProjectService = `${psProject} --filter label=com.docker.compose.service=livekit`;

describe("scripts/phone-test-livekit.sh (T-039 S0)", () => {
  it("refuses unknown arguments without printing secrets", () => {
    const res = runScript(["bogus"]);
    expect(res.status).toBe(1);
    expect(res.output).toMatch(/usage/i);
    expect(res.output).not.toContain(DEV_KEY);
    expect(res.output).not.toContain(DEV_SECRET);
    expect(res.trace).toEqual([]);
  });

  it("start launches with exact docker trace, checks container, and creates no ID file", () => {
    const res = runScript(["start"]);
    expect(res.status).toBe(0);
    expect(existsSync(join(box.dataDir, "phone-test-livekit.id"))).toBe(false);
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

  it("F-T-039-162: start refuses with exit 3 when test container is already running", () => {
    putContainer(FAKE_ID);
    const res = runScript(["start"]);
    expect(res.status).toBe(3);
    expect(res.output).toContain(`Already running (${FAKE_ID.slice(0, 12)}). Use check, or stop it first.`);
    expect(res.trace).toEqual([psProject]);
  });

  it("F-T-039-225/241: two overlapping starts serialize via flock: one exits 0, one exits 3, compose up runs once", async () => {
    const runAsync = () => new Promise<{ status: number | null; output: string }>((resolve) => {
      const child = spawn("/bin/bash", [box.script, "start"], { cwd: box.root, env: childEnv({ FAKE_COMPOSE_DELAY: "0.4" }) });
      let output = "";
      child.stdout.on("data", (d: Buffer) => { output += d.toString("utf8"); });
      child.stderr.on("data", (d: Buffer) => { output += d.toString("utf8"); });
      child.on("close", (status) => resolve({ status, output }));
    });
    const [a, b] = await Promise.all([runAsync(), runAsync()]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([0, 3]);
    const blocked = a.status === 3 ? a : b;
    expect(blocked.output).toMatch(/another start is under way/i);
    const composeCalls = readFileSync(box.traceFile, "utf8").split("\n").filter((l) => l.startsWith("docker compose "));
    expect(composeCalls).toHaveLength(1);

    // Missing/failing flock exits 1 with its own error, never exit 3 "another start is under way".
    writeFileSync(join(box.binDir, "flock"), "#!/bin/bash\nexit 2\n", { mode: 0o755 });
    const flockErr = runScript(["start"]);
    expect(flockErr.status).toBe(1);
    expect(flockErr.output).toMatch(/could not acquire lock/i);
    expect(flockErr.output).not.toMatch(/another start is under way/i);
  });

  it("F-T-039-165/226: start fails with exit 1 on compose up failure and any port-probe exit other than 10", () => {
    for (const exitCode of ["0", "1", "2"]) {
      const probe = runScript(["start"], { FAKE_PORT_PROBE_EXIT: exitCode });
      expect({ exitCode, status: probe.status }).toEqual({ exitCode, status: 1 });
      expect(probe.trace).toEqual([psProject]);
    }
    const up = runScript(["start"], { FAKE_UP_FAIL: "1" });
    expect(up.status).toBe(1);
    expect(up.output).toMatch(/compose up did not finish.*stop/i);
    expect(up.trace).toHaveLength(2);
    const unhealthy = runScript(["start"], { FAKE_HEALTH: "unhealthy" });
    expect(unhealthy.status).toBe(1);
    expect(unhealthy.output).toMatch(/compose up did not finish.*stop/i);
  });

  it("start refuses when port 17880 or 17881 is taken (exit 11) and names the port", () => {
    for (const port of ["17880", "17881"]) {
      const res = runScript(["start"], { FAKE_TAKEN_PORT: port });
      expect(res.status).toBe(1);
      expect(res.output).toContain(port);
      expect(res.output).toMatch(/nothing was changed/i);
      expect(res.trace).toEqual([psProject]);
    }
  });

  it("F-T-039-221/222/223/228: check refuses multiline/suffix config, newline service, and failed inspect/port with plausible stdout", () => {
    expect(runScript(["check"]).status).toBe(1);

    putContainer(FAKE_ID);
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
      ["service ending in newline", { service: "livekit\n" }, {}],
      ["old image", { image: "livekit/livekit-server:v1.13.0" }, {}],
      ["partial config", { config: '{"rtc":{"tcp_port":17881,"force_tcp":true}}' }, {}],
      ["prefix-only config", { config: `${EXPECTED_CONFIG}x` }, {}],
      ["multiline config", { config: `${EXPECTED_CONFIG}\nextra` }, {}],
      ["0.0.0.0 port", { ports: "7880/tcp -> 0.0.0.0:17880\n17881/tcp -> 127.0.0.1:17881" }, {}],
      ["extra udp port", { ports: `${EXPECTED_PORTS}\n7882/udp -> 127.0.0.1:17882` }, {}],
    ] as const) {
      putContainer(FAKE_ID, opts);
      const res = runScript(["check"], extraEnv as Record<string, string>);
      expect({ label, status: res.status }).toEqual({ label, status: 1 });
      expect(res.output).not.toContain(DEV_KEY);
    }

    putContainer(FAKE_ID);
    const failInspectRightValue = runScript(["check"], { FAKE_FAIL_INSPECT_WITH_RIGHT_VALUE: "1" });
    expect(failInspectRightValue.status).toBe(1);
    const failInspectStop = runScript(["stop"], { FAKE_FAIL_INSPECT_WITH_RIGHT_VALUE: "1" });
    expect(failInspectStop.status).toBe(1);
    expect(readContainerRunning(FAKE_ID)).toBe(true);
    const failPortWithStdout = runScript(["check"], { FAKE_FAIL: "port", FAKE_FAIL_STDOUT: EXPECTED_PORTS });
    expect(failPortWithStdout.status).toBe(1);
    const badPsId = runScript(["check"], { FAKE_FORCE_PS_ID: FAKE_ID.slice(0, 12) });
    expect(badPsId.status).toBe(1);
    expect(badPsId.output).toMatch(/format/i);
  });

  it("F-T-039-163/221/242: stop matches labels only, creates data/ if absent, and refuses if data/ cannot be created", () => {
    rmSync(box.dataDir, { recursive: true });
    putContainer(FAKE_ID, {
      image: "livekit/livekit-server:v1.13.0",
      health: "unhealthy",
      config: '{"rtc":{"tcp_port":17899,"force_tcp":true}}',
    });
    const res = runScript(["stop"], { FAKE_LOGS: 'started\n{"apiKey": "devkey"}\nready\n' });
    expect(res.status).toBe(0);
    expect(res.output).toMatch(/do not share this file: it holds network addresses and device details/i);
    expect(res.output).toMatch(/0 line\(s\) matching a token/i);
    expect(res.output).not.toContain(DEV_KEY);
    expect(readContainerRunning(FAKE_ID)).toBe(false);
    expect(res.trace).toEqual([
      psProject,
      ...labelsTraceFor(FAKE_ID),
      `docker inspect --format ${FMT_STARTED} ${FAKE_ID}`,
      `docker logs --since ${EXPECTED_STARTED_AT} ${FAKE_ID}`,
      `docker stop ${FAKE_ID}`,
    ]);
    const match = /Saved log: (\S+)/.exec(res.output);
    expect(match?.[1]).toBeTruthy();
    expect(statSync(match![1]!).mode & 0o777).toBe(0o600);

    const second = runScript(["stop"]);
    expect(second.status).toBe(0);
    expect(second.output).toMatch(/nothing runs/i);
    expect(second.trace).toEqual([psProject]);

    // data/ blocked by a regular file: own error, container stays running
    rmSync(box.dataDir, { recursive: true });
    writeFileSync(box.dataDir, "not-a-dir");
    putContainer(FAKE_ID);
    const blocked = runScript(["stop"]);
    expect(blocked.status).toBe(1);
    expect(blocked.output).toMatch(/could not create log directory/i);
    expect(readContainerRunning(FAKE_ID)).toBe(true);
  });

  it("F-T-039-161/221/227: stop never claims success on docker/grep errors and warns on partial log", () => {
    for (const verb of ["ps", "inspect", "logs", "stop"]) {
      putContainer(FAKE_ID);
      const res = runScript(["stop"], { FAKE_FAIL: verb });
      expect({ verb, status: res.status }).toEqual({ verb, status: 1 });
      expect(res.output).not.toMatch(/nothing runs|stopped container/i);
      if (verb === "stop") expect(res.output).toMatch(/may still run.*stop again/i);
      expect(readContainerRunning(FAKE_ID)).toBe(true);
    }

    putContainer(FAKE_ID);
    const psErrWithId = runScript(["stop"], { FAKE_FORCE_PS_ID: FAKE_ID, FAKE_FORCE_PS_EXIT: "2" });
    expect(psErrWithId.status).toBe(1);
    expect(readContainerRunning(FAKE_ID)).toBe(true);

    putContainer(FAKE_ID);
    const partial = runScript(["stop"], { FAKE_PARTIAL_LOGS: "1" });
    expect(partial.status).toBe(1);
    expect(partial.output).toMatch(/do not share/i);
    expect(readContainerRunning(FAKE_ID)).toBe(true);

    putContainer(FAKE_ID);
    writeFileSync(join(box.binDir, "grep"), "#!/bin/bash\nexit 2\n", { mode: 0o755 });
    const grepErr = runScript(["stop"]);
    expect(grepErr.status).toBe(1);
    expect(grepErr.output).toMatch(/do not share/i);
    expect(readContainerRunning(FAKE_ID)).toBe(true);
  });

  it("F-T-039-161/223: stop refuses project yaarian, wrong service, newline service, and two running containers", () => {
    putContainer(OTHER_ID, { project: "yaarian" });
    const foreign = runScript(["stop"], { FAKE_FORCE_PS_ID: OTHER_ID });
    expect(foreign.status).toBe(1);
    expect(foreign.output).toMatch(/project label/i);
    expect(readContainerRunning(OTHER_ID)).toBe(true);

    putContainer(FAKE_ID, { service: "other" });
    const badSvc = runScript(["stop"]);
    expect(badSvc.status).toBe(1);
    expect(badSvc.output).toContain(FAKE_ID.slice(0, 12));
    expect(readContainerRunning(FAKE_ID)).toBe(true);

    putContainer(FAKE_ID, { service: "livekit\n" });
    expect(runScript(["stop"]).status).toBe(1);
    expect(readContainerRunning(FAKE_ID)).toBe(true);

    putContainer(FAKE_ID);
    putContainer(OTHER_ID);
    expect(runScript(["stop"]).status).toBe(1);
    expect(readContainerRunning(FAKE_ID)).toBe(true);
    expect(readContainerRunning(OTHER_ID)).toBe(true);
  });

  it("F-T-039-261: default lock file is outside the checkout and two LIVEKIT_CONFIG entries are refused", () => {
    const scriptText = readFileSync(realScriptPath, "utf8");
    const match = /LOCK_FILE="\$\{PHONE_TEST_LOCK_FILE:-([^}]+)\}"/.exec(scriptText);
    expect(match?.[1]).toBeTruthy();
    const defaultLock = match![1]!;
    expect(defaultLock.startsWith("/")).toBe(true);
    expect(defaultLock.startsWith(`${yaarianDir}/`)).toBe(false);

    putContainer(FAKE_ID);
    const dup = runScript(["check"], { FAKE_EXTRA_CONFIG_ENV: EXPECTED_CONFIG });
    expect(dup.status).toBe(1);
    expect(dup.output).toMatch(/LIVEKIT_CONFIG/);
  });

  it("F-T-039-261: killed start keeps lock held by fake docker compose so a second start exits 3", async () => {
    const startedFile = join(box.fakeDir, "compose-pid");
    const first = spawn("/bin/bash", [box.script, "start"], {
      cwd: box.root,
      env: childEnv({ FAKE_COMPOSE_DELAY: "1.2", FAKE_COMPOSE_STARTED_FILE: startedFile }),
      stdio: "ignore",
    });
    const deadline = Date.now() + 5_000;
    let composePid = 0;
    while (composePid <= 0 && Date.now() < deadline) {
      if (existsSync(startedFile)) {
        const raw = readFileSync(startedFile, "utf8").trim();
        if (/^\d+$/.test(raw) && Number(raw) > 0) composePid = Number(raw);
      }
      if (composePid <= 0) await new Promise((r) => setTimeout(r, 20));
    }
    expect(composePid).toBeGreaterThan(0);
    first.kill("SIGKILL");
    await new Promise((resolveExit) => first.once("exit", resolveExit));

    const second = runScript(["start"]);
    expect(second.status).toBe(3);
    expect(second.output).toMatch(/another start is under way/i);

    // Wait for the fake docker compose child to exit cleanly before temp cleanup.
    const waitEnd = Date.now() + 5_000;
    while (Date.now() < waitEnd) {
      try {
        process.kill(composePid, 0);
        await new Promise((r) => setTimeout(r, 50));
      } catch {
        break;
      }
    }
  });

  it("F-T-039-262: check and stop exit 1 with a plain message when node is missing, and hide invalid env JSON on stderr", () => {
    // Build a PATH containing our docker stub and no node executable.
    const noNodeDir = join(box.root, "no-node-bin");
    mkdirSync(noNodeDir, { recursive: true });
    copyFileSync(join(box.binDir, "docker"), join(noNodeDir, "docker"));
    chmodSync(join(noNodeDir, "docker"), 0o755);
    const probeNode = spawnSync("/bin/bash", ["-c", "command -v node || true"], {
      encoding: "utf8",
      env: { NODE_ENV: "test", PATH: `${noNodeDir}:/usr/bin:/bin` },
    });
    // Use a wrapper that rejects node only if /usr/bin/node exists on this host.
    if (probeNode.stdout.trim()) {
      const noNode = join(noNodeDir, "node");
      writeFileSync(noNode, "#!/bin/bash\nexit 127\n", { mode: 0o755 });
    }
    putContainer(FAKE_ID);
    for (const cmd of ["check", "stop"] as const) {
      const res = runScript([cmd], { PATH: `${noNodeDir}:/usr/bin:/bin` });
      expect({ cmd, status: res.status }).toEqual({ cmd, status: 1 });
      expect(res.output).toContain("Could not run node.");
      expect(readContainerRunning(FAKE_ID)).toBe(true);
    }

    const envMarker = "PRIVATE_ENV_VALUE_DO_NOT_PRINT";
    const badJson = runScript(["check"], { FAKE_BAD_ENV_JSON: `NOT_JSON_${envMarker}` });
    expect(badJson.status).toBe(1);
    expect(badJson.output).not.toContain(envMarker);
  });

  it("stop warns with token count on access_token and bare eyJ... and never prints token", () => {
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
