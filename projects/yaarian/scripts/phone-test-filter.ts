import { isIPv6 } from "node:net";

import type { ExecResult } from "./phone-test-phones.js";

const KEPT_ADDRESSES = new Set(["127.0.0.1", "0.0.0.0"]);

/** Removes secrets, addresses and handles from one line, values included. */
export function sanitizeText(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const secret of secrets) {
    if (secret) out = out.replace(new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "[redacted]");
  }
  return out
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
      return isIPv6(address) ? "[redacted-ip]" : match;
    })
    .replace(/(?<!\d)(?:\d{1,3}\.){3}\d{1,3}(?!\d)/g, (ip) => (KEPT_ADDRESSES.has(ip) ? ip : "[redacted-ip]"));
}

/** For the Metro file, which takes foreign text: also paths and device names. Null drops the line. */
export function filterLogLine(line: string, secrets: readonly string[]): string | null {
  const out = sanitizeText(line, secrets)
    .replace(/(?:\/(?:home|Users)\/|\/root\/|\/mnt\/[a-z]\/Users\/|[a-z]:\\Users\\)[^\s"'():]+/gi, "[redacted-path]")
    .replace(/\b(device(?:[ _-]?name)?|model|product)(["']?\s*[:=]\s*["']?)[^,"'}]+/gi, "$1$2[redacted-device]")
    .replace(/\b[\w-]+['’]s\s+(?:phone|galaxy|pixel|iphone|ipad|redmi|oneplus)[\w +-]*/gi, "[redacted-device]")
    .replace(/\b(?:Pixel|Galaxy|Redmi|OnePlus|Moto|iPhone|iPad|SM-|sdk_gphone)[\w -]*\d\w*/g, "[redacted-device]");
  const random = (out.match(/[\w+=-]{20,}/g) ?? []).some((word) => /\d/.test(word) || (/[a-z]/.test(word) && /[A-Z]/.test(word)));
  return random ? null : out;
}

export interface LiveKitProblem {
  line: string;
  wayOut: string;
}

const DOCKER = "Start Docker if it is stopped";
const BY_HAND = "Look with docker ps and settle that container by hand";

/** The sentences of phone-test-livekit.sh that may reach the screen, rebuilt from checked fields. */
const KNOWN: ReadonlyArray<[RegExp, (field: string) => string, string]> = [
  [/LiveKit was still starting after \d+ s/, () => "LiveKit is still starting", "Try again in a minute"],
  [/Could not list running containers/, () => "Docker could not list the containers", DOCKER],
  [/Could not inspect container ([0-9a-f]{12})/, (id) => `Docker could not inspect container ${id}`, DOCKER],
  [/Could not save logs for container ([0-9a-f]{12})/, (id) => `the log of container ${id} could not be saved, so it was not stopped`, "Free disk space and check that data/ can be written"],
  [/Could not create log directory/, () => "the log folder could not be created, so nothing was stopped", "Check that data/ can be written"],
  [/Could not scan saved log file/, () => "the saved log could not be searched, so nothing was stopped", "Check that data/ can be read"],
  [/docker stop did not finish; container ([0-9a-f]{12})/, (id) => `docker stop did not finish for container ${id}`, "Check Docker"],
  [/Expected at most 1 running/, () => "more than one phone-test container runs", BY_HAND],
  [/Container ([0-9a-f]{12}) has unexpected (?:project|service) label/, (id) => `container ${id} is not the expected one`, BY_HAND],
  [/Could not (?:open|acquire) lock/, () => "the lock file in /tmp could not be used", "Check who owns it"],
  [/Host port 127\.0\.0\.1:(17880|17881) is already taken/, (port) => `port ${port} is already taken`, "Close the program on that port"],
  [/docker compose (?:create|up) did not finish/, () => "docker compose did not finish", DOCKER],
  [/Could not write .*phone-test-livekit\.lock|Could not write .*\.owner/, () => "the owner record could not be written", "Check who owns the record next to the lock file in /tmp"],
];

export function liveKitProblem(res: ExecResult): LiveKitProblem | null {
  const errors = res.stderr.split("\n").filter((line) => line.startsWith("ERROR: ")).join("\n");
  for (const [pattern, sentence, wayOut] of KNOWN) {
    const found = pattern.exec(errors);
    if (found) return { line: sentence(found[1] ?? ""), wayOut };
  }
  return null;
}

export function liveKitTokenWarning(res: ExecResult): string | null {
  const found = /^WARNING: saved log contains (\d+)? ?.*token/m.exec(`${res.stdout}\n${res.stderr}`)
    ?? /WARNING:.*token/.exec(`${res.stdout}\n${res.stderr}`);
  if (!found) return null;
  return `WARNING: the saved LiveKit log in data/ holds ${found[1] ?? "some"} line(s) with a token; do not share it.`;
}
