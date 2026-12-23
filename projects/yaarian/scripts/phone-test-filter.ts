import { isIPv6 } from "node:net";

import type { ExecResult } from "./phone-test-phones.js";

const COLOUR_CODES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const KEPT_ADDRESSES = new Set(["127.0.0.1", "0.0.0.0"]);

/** Removes secrets, addresses and handles from one line, values included. */
export function sanitizeText(text: string, secrets: readonly string[] = []): string {
  // Colour codes and escapes go first: they hide the edges of what follows.
  let out = text.replace(COLOUR_CODES, "").replace(/\\+(["'])/g, "$1");
  for (const secret of secrets) {
    if (secret) out = out.replace(new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "[redacted]");
  }
  return out
    .replace(/([a-z][\w+.-]*:\/\/)[^\s/"']+@/gi, "$1[redacted]@")
    .replace(/eyJ[A-Za-z0-9_.-]{10,}/g, "[redacted-token]")
    .replace(/(authorization["']?\s*[:=]\s*["']?)(?:(?:bearer|basic|token)\s+)?[^\s,"'}]+/gi, "$1[redacted]")
    .replace(/\bbearer\s+[^\s,"'}]+/gi, "[redacted]")
    .replace(/([\w-]*(?:token|secret|password|passwd|api[_-]?key|handle)["']?\s*(?:[:=]|%3D)\s*["']?)[^\s&,"'}]+/gi, "$1[redacted]")
    .replace(/\b(?:devkey|secret)\b/gi, "[redacted-key]")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[redacted-handle]")
    // A scoped package name is followed by "/", a handle is not.
    .replace(/(?<![\w])@[\w.-]{3,}(?![\w./-])/g, "[redacted-handle]")
    .replace(/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, "[redacted-mac]")
    .replace(/[0-9a-f:.]*:[0-9a-f.]*:[0-9a-f:.]*(?:%[\w-]+)?/gi, (match) => {
      const address = match.replace(/^:(?!:)/, "").replace(/(?:%[\w-]+)?\.*$/, "");
      // Also with a port behind it, or a word ending in a hex letter before it.
      const forms = [address, address.replace(/:\d+$/, ""), address.replace(/^[^:]+:/, ""), address.replace(/^[^:]+:|:\d+$/g, "")];
      return forms.some((form) => isIPv6(form)) ? "[redacted-ip]" : match;
    })
    .replace(/(?<!\d)(?:\d{1,3}\.){3}\d{1,3}(?!\d)/g, (ip) => (KEPT_ADDRESSES.has(ip) ? ip : "[redacted-ip]"));
}

/** With "/" or ".": many changes between small, capital and digit, which names and paths do not have. */
function looksRandom(word: string): boolean {
  const changes = word.match(/[a-z](?=[A-Z0-9])|[A-Z](?=[0-9])|[0-9](?=[a-zA-Z])/g)?.length ?? 0;
  return changes / word.length >= 0.25;
}

/** For the Metro file, which takes foreign text: also paths and device names. Null drops the line. */
export function filterLogLine(line: string, secrets: readonly string[]): string | null {
  const out = sanitizeText(line, secrets)
    .replace(/(?:%2F(?:home|Users)%2F|\\+(?:wsl\$|wsl\.localhost)\\+|(?:[a-z]:)?\\+(?:Users|home)\\+)[^\s"'&():]+/gi, "[redacted-path]")
    .replace(/(?:\/(?:home|Users)\/|\/root\/|\/mnt\/[a-z]\/Users\/|[a-z]:\\Users\\)[^\s"'():]+/gi, "[redacted-path]")
    .replace(/\b(device(?:[ _-]?name)?|model|product)(["']?\s*[:=]\s*["']?)[^,"'}]+/gi, "$1$2[redacted-device]")
    .replace(/\b[\w-]+['’]s\s+(?:phone|galaxy|pixel|iphone|ipad|redmi|oneplus)[\w +-]*/gi, "[redacted-device]")
    .replace(/\b(?:Pixel|Galaxy|Redmi|OnePlus|Moto|iPhone|iPad|SM-|sdk_gphone)[\w -]*\d\w*/g, "[redacted-device]");
  const random = (out.match(/[\w+=-]{20,}/g) ?? []).some((word) => /\d/.test(word) || (/[a-z]/.test(word) && /[A-Z]/.test(word)));
  return random || (out.match(/[\w+=/.-]{20,}/g) ?? []).some(looksRandom) ? null : out;
}

export interface LiveKitProblem {
  line: string;
  wayOut: string;
}

const DOCKER = "Start Docker if it is stopped";
const BY_HAND = "Look with docker ps and settle that container by hand";
const remove = (id: string) =>
  `Once it is stopped, this removes only it, and nothing of the test is lost: docker rm ${id}`;

/** The sentences of phone-test-livekit.sh that may reach the screen, rebuilt from checked fields. */
const KNOWN: ReadonlyArray<[RegExp, (field: string) => string, string | ((field: string) => string)]> = [
  [/Container ([0-9a-f]{12}) runs an unexpected image/, (id) => `container ${id} is an old one with another image`, remove],
  [/Container ([0-9a-f]{12}) has an old or unexpected LIVEKIT_CONFIG/, (id) => `container ${id} is an old one with another configuration`, remove],
  [/Container ([0-9a-f]{12}) published ports do not match/, (id) => `container ${id} is an old one with other ports`, remove],
  [/Container ([0-9a-f]{12}) (?:is not running and healthy|did not become healthy)/, (id) => `container ${id} did not become healthy`,
    (id) => `Run again; if it repeats: ${remove(id)}`],
  [/More than one yaarian-phone-test container exists: ([0-9a-f ]+);/, (ids) => `more than one phone-test container exists (${ids.split(" ").map((id) => id.slice(0, 12)).join(", ")})`,
    "Look with docker ps -a; docker rm <id> removes a stopped one, and nothing of the test is lost"],
  [/Could not read published ports of container ([0-9a-f]{12})/, (id) => `Docker could not read the ports of container ${id}`, DOCKER],
  [/Could not check whether host port 127\.0\.0\.1:(17880|17881)/, (port) => `it could not be checked whether port ${port} is free`, "Run again"],
  [/LiveKit was still starting after \d+ s/, () => "LiveKit is still starting", "Try again in a minute"],
  [/Could not list running containers/, () => "Docker could not list the containers", DOCKER],
  [/Could not inspect container ([0-9a-f]{12})/, (id) => `Docker could not inspect container ${id}`, DOCKER],
  [/Could not save logs for container ([0-9a-f]{12})/, (id) => `the log of container ${id} could not be saved, so it was not stopped`, "Free disk space and check that data/ can be written"],
  [/Could not create log directory/, () => "the log folder could not be created, so nothing was stopped", "Check that data/ can be written"],
  [/Could not scan saved log file/, () => "the saved log could not be searched, so nothing was stopped", "Check that data/ can be read"],
  [/docker stop did not finish; container ([0-9a-f]{12})/, (id) => `docker stop did not finish for container ${id}`, "Check Docker"],
  [/Expected at most 1 running/, () => "Docker named more than one running phone-test container, or none that can be read", BY_HAND],
  [/Container ([0-9a-f]{12}) has unexpected (?:project|service) label/, (id) => `container ${id} is not the expected one`, BY_HAND],
  [/Could not (?:open|acquire) lock/, () => "the lock file in /tmp could not be used", "Check who owns it"],
  [/Host port 127\.0\.0\.1:(17880|17881) is already taken/, (port) => `port ${port} is already taken`, "Close the program on that port"],
  [/docker compose (?:create|up) did not finish/, () => "docker compose did not finish", DOCKER],
  [/Could not write .*phone-test-livekit\.lock|Could not write .*\.owner/, () => "the owner record could not be written", "Check who owns the record next to the lock file in /tmp"],
];

export function liveKitProblem(res: ExecResult): LiveKitProblem | null {
  if (res.interrupted) return { line: "the wait for the running start was broken off", wayOut: "Try again in a minute" };
  const errors = res.stderr.split("\n").filter((line) => line.startsWith("ERROR: ")).join("\n");
  for (const [pattern, sentence, wayOut] of KNOWN) {
    const found = pattern.exec(errors);
    if (found) return { line: sentence(found[1] ?? ""), wayOut: typeof wayOut === "string" ? wayOut : wayOut(found[1] ?? "") };
  }
  return null;
}

export function liveKitTokenWarning(res: ExecResult): string | null {
  const found = /^WARNING: saved log contains (\d+)? ?.*token/m.exec(`${res.stdout}\n${res.stderr}`)
    ?? /WARNING:.*token/.exec(`${res.stdout}\n${res.stderr}`);
  if (!found) return null;
  return `WARNING: the saved LiveKit log in data/ holds ${found[1] ?? "some"} line(s) with a token; do not share it.`;
}
