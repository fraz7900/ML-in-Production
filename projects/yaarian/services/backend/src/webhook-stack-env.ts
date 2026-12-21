// T-019.1g-ii (join-check design 5): guards and parsers for the stack-gated reachability tests
// (webhook-stack.test.ts), tested without a Compose project in webhook-stack-env.test.ts.
// Diagnostic messages use fixed codes and numeric details.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function runDocker(
  args: string[],
  run: (file: string, args: string[]) => Promise<{ stdout: string }> = execFileAsync,
): Promise<string> {
  try {
    return (await run("docker", args)).stdout;
  } catch (error) {
    const status = record(error).code;
    // eslint-disable-next-line preserve-caught-error -- Docker errors can contain addresses in stderr.
    throw new Error(`webhook_stack_docker_failed:${typeof status === "number" ? status : "unknown"}`);
  }
}

export function parseDockerInspect(stdout: string): unknown[] {
  let inspected: unknown;
  try {
    inspected = JSON.parse(stdout);
  } catch {
    throw new Error("webhook_stack_inspect_invalid_json");
  }
  if (!Array.isArray(inspected)) throw new Error("webhook_stack_inspect_invalid_json");
  return inspected;
}

export interface Stack {
  project: string;
  livekitPort: number;
  rtcUdpPort: number;
  webhookPort: number;
}

const PROJECT_PATTERN = /^yaarian-t019-[a-z0-9][a-z0-9-]*$/;
const PORT_VARIABLES = [["YAARIAN_LK_PORT", "livekitPort"], ["YAARIAN_LK_UDP", "rtcUdpPort"], ["YAARIAN_WEBHOOK_PORT", "webhookPort"]] as const;

// Only a completely unset YAARIAN_WEBHOOK_STACK skips the gated tests (F-T-019-2405, 2407). Anything else that is not
// a complete, dedicated T-019 project fails fast. The shared default project can never match the pattern.
export function stackFromEnv(env: Record<string, string | undefined>): Stack | undefined {
  const project = env.YAARIAN_WEBHOOK_STACK;
  if (project === undefined) return undefined;
  if (project.trim() === "") throw new Error("webhook_stack_name_empty");
  if (!PROJECT_PATTERN.test(project)) throw new Error("webhook_stack_name_invalid");
  const ports: Record<string, number> = {};
  for (const [variable, key] of PORT_VARIABLES) {
    const raw = env[variable];
    if (raw === undefined || raw.trim() === "") throw new Error(`webhook_stack_port_missing:${variable}`);
    ports[key] = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  }
  const values = Object.values(ports);
  if (values.some((port) => !Number.isInteger(port) || port < 1 || port > 65_535) || new Set(values).size !== values.length) {
    throw new Error("webhook_stack_ports_invalid");
  }
  return { project, livekitPort: ports.livekitPort!, rtcUdpPort: ports.rtcUdpPort!, webhookPort: ports.webhookPort! };
}

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? value as Record<string, unknown> : {});

// The merged LiveKit config the override installed, read back from `docker inspect` of the one container found.
export function containerProblems(inspected: unknown, stack: Stack): string[] {
  const problems: string[] = [];
  const host = record(record(inspected).HostConfig);
  const config = record(record(inspected).Config);
  if (host.NetworkMode !== "host") problems.push("network_mode_not_host");
  if (Object.keys(record(host.PortBindings)).length > 0) problems.push("ports_published");
  if (record(config.Labels)["com.docker.compose.project"] !== stack.project) problems.push("project_mismatch");
  const entry = (Array.isArray(config.Env) ? config.Env as unknown[] : []).find((line) => typeof line === "string" && line.startsWith("LIVEKIT_CONFIG="));
  if (typeof entry !== "string") return [...problems, "livekit_config_missing"];
  let parsed: Record<string, unknown>;
  try {
    parsed = record(JSON.parse(entry.slice("LIVEKIT_CONFIG=".length)));
  } catch {
    return [...problems, "livekit_config_invalid"];
  }
  const rtc = record(parsed.rtc);
  if (parsed.port !== stack.livekitPort) problems.push("signaling_port_mismatch");
  if (rtc.udp_port !== stack.rtcUdpPort) problems.push("rtc_udp_port_mismatch");
  if (rtc.tcp_port !== 0) problems.push("rtc_tcp_enabled");
  if (record(parsed.room).auto_create !== false) problems.push("auto_create_enabled");
  if (JSON.stringify(parsed.bind_addresses) !== JSON.stringify(["127.0.0.1"])) problems.push("bind_not_loopback");
  if (JSON.stringify(record(parsed.webhook).urls) !== JSON.stringify([`http://127.0.0.1:${stack.webhookPort}/internal/livekit`])) {
    problems.push("webhook_url_mismatch");
  }
  return problems;
}

export interface OwnedSocket {
  proto: "tcp" | "udp";
  state: string;
  local: { address: string; port: number };
  remote: { address: string; port: number };
}

const TCP_LISTEN = "0A";
const TCP_ESTABLISHED = "01";
const LOOPBACK_V4 = "0100007F";
const LOOPBACK_V6 = "00000000000000000000000001000000";
const WILDCARD = /^0+$/;

const endpoint = (value: string) => {
  const [address = "", port = "0"] = value.split(":");
  return { address, port: parseInt(port, 16) };
};

// Input: the container's socket inodes (`socket:[N]` lines of /proc/1/fd), then `== tcp`, `== tcp6`, `== udp`, `== udp6`
// followed by the /proc/net table of the host network namespace (host networking). Keeps the container's own TCP
// listeners and established connections and all its UDP sockets (F-T-019-2424).
export function parseOwnedSockets(output: string): OwnedSocket[] {
  const [owned = "", ...tables] = output.split("== ");
  const inodes = new Set(owned.match(/\d+/g));
  return tables.flatMap((table) => {
    const [name = "", ...rows] = table.split("\n");
    const proto = name.trim().startsWith("udp") ? "udp" : "tcp";
    return rows.slice(1).map((row) => row.trim().split(/\s+/))
      .filter((cells) => cells[9] !== undefined && inodes.has(cells[9]) && cells[1] !== undefined && cells[2] !== undefined && cells[3] !== undefined
        && (proto === "udp" || cells[3] === TCP_LISTEN || cells[3] === TCP_ESTABLISHED))
      .map((cells) => ({ proto, state: cells[3]!, local: endpoint(cells[1]!), remote: endpoint(cells[2]!) }));
  });
}

const isLoopbackAddress = (address: string) => address === LOOPBACK_V4 || address === LOOPBACK_V6;

// A socket is a leak when it is bound anywhere but loopback, or is connected to a peer that is not on loopback.
export function nonLoopbackSockets(sockets: OwnedSocket[]): OwnedSocket[] {
  return sockets.filter((socket) => !isLoopbackAddress(socket.local.address)
    || (socket.state === TCP_ESTABLISHED && !isLoopbackAddress(socket.remote.address) && !WILDCARD.test(socket.remote.address)));
}

export function leakCodes(sockets: OwnedSocket[]): string[] {
  return nonLoopbackSockets(sockets).map(({ proto, state, local }) => `${proto}:${state}:${local.port}`);
}
