/**
 * The only two facts the app reads from WebRTC statistics. A statistics report also holds both sides' IP addresses,
 * which must never reach a log or a screen (PROJECT.md privacy), so the result is built field by field and nothing else
 * from the report leaves this module.
 */
export interface SelectedTransport {
  readonly transport: "udp" | "tcp";
  readonly remotePort: number;
}

type Entry = Readonly<Record<string, unknown>>;

/** The map-like shape of an `RTCStatsReport`; on React Native it is a real `Map` of the Android module's JSON. */
interface ReportLike {
  get(id: string): unknown;
  forEach(run: (value: unknown) => void): void;
}

const MAX_PORT = 65_535;
const DIRECT_LOCAL_CANDIDATE_TYPES: ReadonlySet<unknown> = new Set(["host", "srflx", "prflx"]);

const isReport = (value: unknown): value is ReportLike =>
  typeof value === "object" && value !== null && "get" in value && "forEach" in value;

const entry = (value: unknown, type: string): Entry | null =>
  typeof value === "object" && value !== null && (value as Entry)["type"] === type ? (value as Entry) : null;

const only = <T>(items: readonly T[]): T | null => (items.length === 1 ? (items[0] as T) : null);

/** The pair the transport names; a report without that field counts only a single pair flagged `selected`. */
function selectedPair(report: ReportLike): Entry | null {
  const named: string[] = [];
  const flagged: Entry[] = [];
  report.forEach((value) => {
    const id = entry(value, "transport")?.["selectedCandidatePairId"];
    if (typeof id === "string") named.push(id);
    const pair = entry(value, "candidate-pair");
    if (pair !== null && pair["selected"] === true) flagged.push(pair);
  });
  if (named.length === 0) return only(flagged);
  const id = only([...new Set(named)]);
  return id === null ? null : entry(report.get(id), "candidate-pair");
}

const referenced = (report: ReportLike, id: unknown, type: string): Entry | null =>
  typeof id === "string" ? entry(report.get(id), type) : null;

/**
 * Null whenever the report does not say: an unknown transport is never reported as a known one. A transport reading
 * names the selected path only and is not proof that audio flows; bytes sent and received must be checked separately;
 * the app does not do this yet.
 */
export function readSelectedTransport(report: unknown): SelectedTransport | null {
  if (!isReport(report)) return null;
  const pair = selectedPair(report);
  if (pair === null || pair["state"] !== "succeeded") return null;
  const local = referenced(report, pair["localCandidateId"], "local-candidate");
  // Through a relay the remote port is not the one this phone connects to; anything outside the known direct types may be a relay.
  if (local === null || !DIRECT_LOCAL_CANDIDATE_TYPES.has(local["candidateType"])) return null;
  const remote = referenced(report, pair["remoteCandidateId"], "remote-candidate");
  if (remote === null) return null;
  const protocol = typeof remote["protocol"] === "string" ? remote["protocol"].toLowerCase() : null;
  const port = remote["port"];
  if (protocol !== "udp" && protocol !== "tcp") return null;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > MAX_PORT) return null;
  return { transport: protocol, remotePort: port };
}
