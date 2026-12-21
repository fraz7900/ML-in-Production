import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { containerProblems, leakCodes, nonLoopbackSockets, parseDockerInspect, parseOwnedSockets, runDocker, stackFromEnv } from "./webhook-stack-env.js";

// T-019.1g-ii fix 1 (PR #144 round 1): the stack-gated checks need a real Compose project, but their guards do not.
// F-T-019-2405/2407 (fail fast), 2401 (no addresses in docs), 2406 and 2422 (override files), 2402/2424 (socket rules).

const ports = { YAARIAN_LK_PORT: "27880", YAARIAN_LK_UDP: "27882", YAARIAN_WEBHOOK_PORT: "28081" };
const project = "yaarian-t019-1g";

it("reports only the fixed Docker failure code and exit status (F-T-019-2481, 2601)", async () => {
  const address = "127.0.0.1:2376";
  const stderr = `dial tcp ${address}: connect: connection refused`;
  const run = vi.fn().mockRejectedValue(Object.assign(new Error(`Command failed: docker ps\n${stderr}`), { code: 1, stderr }));

  const result = runDocker(["ps"], run);
  await expect(result).rejects.not.toThrow(address);
  await expect(result).rejects.toThrow(/^webhook_stack_docker_failed:1$/);
  expect(run).toHaveBeenCalledWith("docker", ["ps"]);
});

it("reports a fixed code for malformed Docker inspect output (F-T-019-2621)", () => {
  expect(() => parseDockerInspect("dial 127.0.0.1:2376")).toThrow(/^webhook_stack_inspect_invalid_json$/);
});

it.each(["{}", '"x"'])("reports a fixed code for non-array Docker inspect output %s (F-T-019-2661)", (stdout) => {
  expect(() => parseDockerInspect(stdout)).toThrow(/^webhook_stack_inspect_invalid_json$/);
});

describe("stackFromEnv (F-T-019-2405, 2407)", () => {
  it("skips only when YAARIAN_WEBHOOK_STACK is completely unset", () => {
    expect(stackFromEnv({})).toBeUndefined();
    expect(stackFromEnv({ ...ports })).toBeUndefined();
  });

  it.each(["", "   "])("fails fast on an empty project name %j", (value) => {
    expect(() => stackFromEnv({ YAARIAN_WEBHOOK_STACK: value, ...ports })).toThrow(/webhook_stack_name_empty/);
  });

  it.each(["yaarian", "default", "yaarian-other", "Yaarian-T019-x"])("refuses %j (not a T-019 project, never the shared one)", (name) => {
    expect(() => stackFromEnv({ YAARIAN_WEBHOOK_STACK: name, ...ports })).toThrow(/webhook_stack_name_invalid/);
  });

  it.each(Object.keys(ports))("fails fast when %s is missing", (missing) => {
    const { [missing as keyof typeof ports]: _omitted, ...rest } = ports;
    void _omitted;
    expect(() => stackFromEnv({ YAARIAN_WEBHOOK_STACK: project, ...rest })).toThrow(new RegExp(`webhook_stack_port_missing:${missing}`));
  });

  it("refuses ports that are not distinct valid ports", () => {
    expect(() => stackFromEnv({ YAARIAN_WEBHOOK_STACK: project, ...ports, YAARIAN_WEBHOOK_PORT: "27880" })).toThrow(/webhook_stack_ports_invalid/);
    expect(() => stackFromEnv({ YAARIAN_WEBHOOK_STACK: project, ...ports, YAARIAN_LK_UDP: "abc" })).toThrow(/webhook_stack_ports_invalid/);
  });

  it("returns the project and numeric ports", () => {
    expect(stackFromEnv({ YAARIAN_WEBHOOK_STACK: project, ...ports })).toEqual({
      project, livekitPort: 27880, rtcUdpPort: 27882, webhookPort: 28081 });
  });
});

describe("containerProblems (F-T-019-2405)", () => {
  const stack = { project, livekitPort: 27880, rtcUdpPort: 27882, webhookPort: 28081 };
  const livekitConfig = {
    port: 27880, bind_addresses: ["127.0.0.1"], rtc: { tcp_port: 0, udp_port: 27882 }, room: { auto_create: false },
    webhook: { api_key: "devkey", urls: ["http://127.0.0.1:28081/internal/livekit"] }, // pragma: allowlist secret
  };
  const inspected = (over: { network?: string; bindings?: object; project?: string; config?: object } = {}) => ({
    HostConfig: { NetworkMode: over.network ?? "host", PortBindings: over.bindings ?? {} },
    Config: { Labels: { "com.docker.compose.project": over.project ?? project },
      Env: [`LIVEKIT_CONFIG=${JSON.stringify(over.config ?? livekitConfig)}`] },
  });

  it("accepts the dedicated host-network container of the override", () => {
    expect(containerProblems(inspected(), stack)).toEqual([]);
  });

  it.each([
    ["network_mode_not_host", { network: "bridge" }],
    ["ports_published", { bindings: { "7880/tcp": [{ HostPort: "7880" }] } }],
    ["project_mismatch", { project: "yaarian" }],
    ["signaling_port_mismatch", { config: { ...livekitConfig, port: 7880 } }],
    ["rtc_udp_port_mismatch", { config: { ...livekitConfig, rtc: { tcp_port: 0, udp_port: 7882 } } }],
    ["rtc_tcp_enabled", { config: { ...livekitConfig, rtc: { tcp_port: 7881, udp_port: 27882 } } }],
    ["auto_create_enabled", { config: { ...livekitConfig, room: { auto_create: true } } }],
    ["webhook_url_mismatch", { config: { ...livekitConfig, webhook: { api_key: "devkey", urls: ["http://127.0.0.1:3001/internal/livekit"] } } }], // pragma: allowlist secret
    ["bind_not_loopback", { config: { ...livekitConfig, bind_addresses: ["0.0.0.0"] } }],
  ])("reports %s", (problem, over) => {
    expect(containerProblems(inspected(over), stack)).toContain(problem);
  });

  it("reports a container without the merged LIVEKIT_CONFIG", () => {
    expect(containerProblems({ HostConfig: { NetworkMode: "host", PortBindings: {} }, Config: { Labels: { "com.docker.compose.project": project }, Env: [] } }, stack))
      .toContain("livekit_config_missing");
  });
});

describe("socket parsing (F-T-019-2402, 2424)", () => {
  const row = (local: string, remote: string, state: string, inode: string) =>
    `   1: ${local} ${remote} ${state} 00000000:00000000 00:00000000 00000000  1000        0 ${inode} 1 0000000000000000 100 0 0 10 0`;
  const header = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode";
  const dump = (tcp: string[], udp: string[], owned: string[]) => [
    ...owned.map((inode) => `socket:[${inode}]`), "== tcp", header, ...tcp, "== tcp6", header, "== udp", header, ...udp, "== udp6", header, ""].join("\n");

  it("keeps only the container's own sockets, its TCP listeners and established connections, and every UDP socket", () => {
    const sockets = parseOwnedSockets(dump(
      [row("0100007F:6CE8", "00000000:0000", "0A", "11"), row("0100007F:6CE8", "0100007F:AAAA", "01", "11"),
        row("0100007F:0050", "00000000:0000", "0A", "99"), row("0100007F:6CE8", "0100007F:BBBB", "06", "11")],
      [row("0100007F:6CEA", "00000000:0000", "07", "12")], ["11", "12"]));
    expect(sockets.map(({ proto, state, local }) => `${proto}:${state}:${local.port}`)).toEqual(["tcp:0A:27880", "tcp:01:27880", "udp:07:27882"]);
  });

  it("flags non-loopback local binds, wildcards and non-loopback peers", () => {
    const sockets = parseOwnedSockets(dump(
      [row("00000000:6CE9", "00000000:0000", "0A", "11"), row("0100007F:6CE8", "0100007F:AAAA", "01", "11"),
        row("0100007F:6CE8", "AC1301A0:AAAA", "01", "11")],
      [row("0100007F:6CEA", "00000000:0000", "07", "12"), row("0400A8C0:6CEA", "00000000:0000", "07", "12")], ["11", "12"]));
    expect(nonLoopbackSockets(sockets).map(({ proto, state, local }) => `${proto}:${state}:${local.port}`))
      .toEqual(["tcp:0A:27881", "tcp:01:27880", "udp:07:27882"]);
  });

  it("reports leaking sockets without addresses in their codes (F-T-019-2461, 2491)", () => {
    const sockets = parseOwnedSockets(dump(
      [row("0100007F:6CE8", "AC1301A0:AAAA", "01", "11")],
      [row("0400A8C0:6CEA", "00000000:0000", "07", "12")], ["11", "12"]));
    const codes = leakCodes(sockets);
    expect(codes.join(",")).not.toMatch(/[0-9A-F]{8}/i);
    expect(codes).toEqual(["tcp:01:27880", "udp:07:27882"]);
  });
});

describe("override files (F-T-019-2401, 2406, 2422)", () => {
  const override = readFileSync(new URL("../../../infra/docker-compose.webhook.yml", import.meta.url), "utf8");
  const doc = readFileSync(new URL("../docs/join-check.md", import.meta.url), "utf8");

  it("fails without a project name, so it can never apply to the shared default project", () => {
    expect(override).toMatch(/^name: \$\{YAARIAN_WEBHOOK_STACK:\?[^}]+\}$/m);
  });

  it("keeps the webhook signer fixed to the installed dev key (no separate key-name variable)", () => {
    expect(override).not.toMatch(/KEY_NAME/);
    expect(override).toMatch(/"webhook":\{"api_key":"devkey"/); // pragma: allowlist secret
  });

  it("puts the secrets pragma on the single line that carries the config", () => {
    const config = override.split("\n").filter((line) => line.includes('"api_key":"devkey"')); // pragma: allowlist secret
    expect(config).toHaveLength(1);
    expect(config[0]).toMatch(/# pragma: allowlist secret$/);
  });

  it("publishes no address outside loopback in the join-check notes (public repository)", () => {
    const literals = doc.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? [];
    expect(literals.filter((address) => !address.startsWith("127.") && address !== "0.0.0.0" && !address.startsWith("127"))).toEqual([]);
  });
});
