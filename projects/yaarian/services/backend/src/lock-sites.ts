// T-029 S0a: static lock-site scan (docs/lock-coupling-design.md section 1 inventory, section 3 "Membership fence
// first", and the P-static rule). Test-only. `scanSource` lists explicit row locks, advisory locks, the old account-lock
// helpers and the UPDATEs that take an implicit FOR NO KEY UPDATE on a row two friends share. `s0Violations` checks the
// S0 rules; S0a only reports them, S0b enforces them. Textual: callees are followed by name, across files.
export type LockKind = "row-lock" | "advisory-session" | "advisory-xact" | "helper-call" | "implicit-update";

export interface LockSite { file: string; line: number; kind: LockKind; text: string }
export interface RuleViolation { rule: string; file: string; line: number; text: string }
interface Segment { file: string; name: string; line: number; text: string }

const OLD_HELPERS = ["lockAccounts", "lockFriendship", "lockActiveFriendship", "activeFriendship", "lockCall"];
const PATTERNS: Array<[LockKind, RegExp]> = [
  ["row-lock", /\bFOR (?:NO KEY UPDATE|UPDATE|KEY SHARE|SHARE)\b/],
  ["advisory-session", /\bpg_(?:try_)?advisory_(?:lock|unlock)(?:_all|_shared)?\s*\(/],
  ["advisory-xact", /\bpg_(?:try_)?advisory_xact_lock(?:_shared)?\s*\(/],
  ["helper-call", new RegExp(`\\b(?:${OLD_HELPERS.join("|")})\\s*\\(`)],
  ["implicit-update", /\bUPDATE (?:friendships|accounts)\b/],
];
// Request create, request respond and block (the membership transitions of design section 3).
const MEMBERSHIP = ["POST /V1/FRIEND-REQUESTS", "POST /V1/FRIEND-REQUESTS/:ID/ACTIONS", "POST /V1/BLOCKS"];
const ACCOUNT_FU = /\bFROM accounts\b[^`;]*FOR (?:NO KEY )?UPDATE/;
const ACCOUNT_FU_EACH = /\bFROM accounts\b[^`;]*?FOR (?:NO KEY )?UPDATE/g;
const OWN_ROW_LOCK = /^FROM accounts WHERE id = \$1 FOR NO KEY UPDATE$/;
const OWN_ID_ARGUMENT = /^["'`]\s*,\s*\[me\]/;
// The row-lock mode of a lock on `calls` that is not FOR UPDATE (FOR SHARE is never allowed, S0-8).
const CALLS_ROW_LOCK = /\bFROM calls\b[^`;"]*?FOR (NO KEY UPDATE|KEY SHARE|SHARE)\b/g;
const A_SHARED = /pg_advisory_xact_lock_shared\s*\(\s*0\s*,/;
// The pair key P in each mode: the key function must hold both (shared for pair paths, exclusive for membership).
const P_SHARED = /pg_advisory_xact_lock_shared\s*\(\s*\$1/;
const P_EXCLUSIVE = /pg_advisory_xact_lock\s*\(\s*\$1/;
// The call key C: a negated second int, so it shares no key space with A or P (S0-6).
const CALL_KEY = "lockCallKey";
const CALL_KEY_CALL = /\blockCallKey\s*\(/;
const NEGATED_PAIR = /pg_advisory_xact_lock(?:_shared)?\s*\(\s*\$1(?:::int)?\s*,\s*-\s*\$2/;
const NEGATED_PAIR_ALL = new RegExp(NEGATED_PAIR.source, "g");
const ADVISORY_CALL = /pg_advisory_xact_lock(?:_shared)?\s*\(/g;
// A transaction key inside a `pool.query(...)` statement, which may span lines (a statement ends at its `;`).
const POOL_KEY = /\bpool\s*\.\s*query\b[^;]*?pg_(?:try_)?advisory_xact_lock/g;
const BOUNDARY = /^(?:export )?(?:async )?function (\w+)|^(?:export )?const (\w+) = (?:async )?\(|^\s+app\.(get|post|put)\("([^"]+)"/;

export function scanSource(file: string, source: string): LockSite[] {
  return source.split("\n").flatMap((text, index) => {
    if (/^\s*(?:\/\/|\*)/.test(text) || /\bfunction \w+\(/.test(text)) return [];
    return PATTERNS.filter(([, pattern]) => pattern.test(text))
      .map(([kind]) => ({ file, line: index + 1, kind, text: text.trim().slice(0, 100) }));
  });
}

// Top-level functions and route handlers, each running to the next one.
function segments(file: string, source: string): Segment[] {
  const lines = source.split("\n");
  const starts = lines.flatMap((text, index) => {
    const match = BOUNDARY.exec(text);
    return match ? [{ index, name: match[1] ?? match[2] ?? `${match[3]!.toUpperCase()} ${match[4]!.toUpperCase()}` }] : [];
  });
  return starts.map((start, k) => ({ file, name: start.name, line: start.index + 1,
    text: lines.slice(start.index, starts[k + 1]?.index ?? lines.length).join("\n") }));
}

// D-166, refined by F-T-029-461 and 462: what the membership transaction itself runs. Comments are removed first, so a
// comment never hides or starts a call. Of a deliver( or deliver.required( call only the function-literal arguments are
// dropped: they are dispatched after COMMIT, in their own transactions (change() in delivery.ts). Every other argument
// (a recipient list) is evaluated inside the transaction and stays. Brackets are counted textually, like the rest.
function inTransaction(text: string): string {
  return keepEvaluated(stripComments(text));
}

const DELIVER_CALL = /\bdeliver(?:\.required)?\s*\(/;
const QUOTES = "\"'`";

// Index just past the string literal that starts at `start`.
function stringEnd(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length && text[index] !== text[start]) index += text[index] === "\\" ? 2 : 1;
  return index + 1;
}

function stripComments(text: string): string {
  let out = "";
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    if (QUOTES.includes(char)) {
      const end = stringEnd(text, index);
      out += text.slice(index, end);
      index = end;
    } else if (text.startsWith("//", index)) {
      const end = text.indexOf("\n", index);
      index = end < 0 ? text.length : end;
    } else if (text.startsWith("/*", index)) {
      const end = text.indexOf("*/", index + 2);
      index = end < 0 ? text.length : end + 2;
      out += " ";
    } else {
      out += char;
      index++;
    }
  }
  return out;
}

// The top-level commas of `text` and the index where its bracket depth first drops below zero (its closing bracket).
function topLevel(text: string): { commas: number[]; close: number } {
  const commas: number[] = [];
  let depth = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (QUOTES.includes(char)) index = stringEnd(text, index) - 1;
    else if ("([{".includes(char)) depth++;
    else if (")]}".includes(char) && --depth < 0) return { commas, close: index };
    else if (char === "," && depth === 0) commas.push(index);
  }
  return { commas, close: text.length };
}

function isFunctionLiteral(argument: string): boolean {
  const code = argument.trim().replace(/^async\b\s*/, "");
  if (/^function\b|^\w+\s*=>/.test(code)) return true;
  if (!code.startsWith("(")) return false;
  return /^\s*(?::[^=]*)?=>/.test(code.slice(topLevel(code.slice(1)).close + 2));
}

function keepEvaluated(code: string): string {
  const found = DELIVER_CALL.exec(code);
  if (!found) return code;
  const argsStart = found.index + found[0].length;
  const { commas, close } = topLevel(code.slice(argsStart));
  const bounds = [-1, ...commas, close];
  const kept = bounds.slice(1).map((end, k) => code.slice(argsStart + bounds[k]! + 1, argsStart + end))
    .filter((argument) => !isFunctionLiteral(argument));
  return `${code.slice(0, found.index)}${kept.map(keepEvaluated).join("\n")}\n${keepEvaluated(code.slice(argsStart + close + 1))}`;
}

export function s0Violations(sources: ReadonlyMap<string, string>): RuleViolation[] {
  const all = [...sources].flatMap(([file, source]) => segments(file, source));
  const byName = new Map(all.map((segment) => [segment.name, segment]));
  const aliases = [...sources.values()].flatMap((source) => [...source.matchAll(/\b(\w+) as (\w+)\b|\bconst (\w+) = (\w+);/g)]
    .flatMap((m) => (OLD_HELPERS.includes(m[1] ?? m[4] ?? "") ? [m[2] ?? m[3]!] : [])));
  const forbidden = new Set([...OLD_HELPERS, ...aliases]);
  const callees = (segment: Segment) => [...inTransaction(segment.text).matchAll(/\b(\w+)\s*\(/g)].map((m) => m[1]!).filter((n) => n !== segment.name);
  const reaches = (segment: Segment, direct: (s: Segment) => boolean, seen = new Set<string>()): boolean => {
    if (seen.has(segment.name)) return false;
    seen.add(segment.name);
    return direct(segment) || callees(segment).some((name) => {
      const callee = byName.get(name);
      return callee !== undefined && reaches(callee, direct, seen);
    });
  };
  const violation = (rule: string, segment: Segment | undefined, text: string): RuleViolation =>
    ({ rule, file: segment?.file ?? "db.ts", line: segment?.line ?? 0, text });
  const out: RuleViolation[] = [];

  // S0-1: shared account keys come before any account FOR UPDATE, and A comes before P inside the key function.
  const keyFn = all.find((segment) => A_SHARED.test(segment.text));
  if (!keyFn) out.push(violation("S0-1 no function takes the shared account key A(x) = (0, lock_seq)", undefined, "missing"));
  else if (!P_SHARED.test(keyFn.text) || !P_EXCLUSIVE.test(keyFn.text)
    || keyFn.text.search(A_SHARED) > Math.min(keyFn.text.search(P_SHARED), keyFn.text.search(P_EXCLUSIVE))) {
    out.push(violation("S0-1 the key function must take A shared, then the pair key P in both modes", keyFn, keyFn.name));
  }
  for (const segment of all.filter((candidate) => ACCOUNT_FU.test(candidate.text))) {
    // EVERY account lock of the segment is judged (F-T-029-1021), not only the first.
    for (const found of segment.text.matchAll(ACCOUNT_FU_EACH)) {
      const before = segment.text.slice(0, found.index);
      const keyed = A_SHARED.test(before) || (keyFn !== undefined && new RegExp(`\\b${keyFn.name}\\(`).test(before));
      // The own-row class (S2a, design section 3 "Own settings"): outside lockAccounts only FOR NO KEY UPDATE on ONE account
      // row, bound to the requester's own id (`WHERE id = $1 ... [me]`), after the keys (F-T-029-1022). Any other account
      // lock, in either mode, stays reserved to lockAccounts.
      const own = OWN_ROW_LOCK.test(found[0]) && OWN_ID_ARGUMENT.test(segment.text.slice(found.index + found[0].length));
      if (!keyed || (segment.name !== "lockAccounts" && !own)) {
        out.push(violation("S0-1 account FOR UPDATE outside lockAccounts, or not after the shared keys", segment, segment.name));
        break;
      }
    }
  }
  // S0-2: membership takes P exclusive and no account FOR UPDATE or old helper, through any alias or callee.
  for (const segment of all.filter((candidate) => MEMBERSHIP.includes(candidate.name))) {
    if (reaches(segment, (s) => ACCOUNT_FU.test(inTransaction(s.text)) || callees(s).some((name) => forbidden.has(name)))) {
      out.push(violation("S0-2 membership route reaches an account FOR UPDATE or the old helper", segment, segment.name));
    }
    // The mode is judged at the call site: the key function's own exclusive branch does not count for its callers.
    if (!reaches(segment, (s) => s !== keyFn && (/pg_advisory_xact_lock\s*\(/.test(s.text) || /\(\s*[^)]*"exclusive"\s*\)/.test(s.text)))) {
      out.push(violation("S0-2 membership route takes no exclusive pair key", segment, segment.name));
    }
  }
  // S0-6 (D-182): the call key C(x, y) = (lo, -hi) is taken only by lockCallKey, which takes no A key and negates the object,
  // and every caller takes the pair keys (A, then P) first. Absent from a source set that has no lockCallKey.
  for (const segment of all.filter((candidate) => candidate.name !== CALL_KEY && NEGATED_PAIR.test(stripComments(candidate.text)))) {
    out.push(violation("S0-6 the call key (lo, -hi) outside lockCallKey", segment, segment.name));
  }
  // Every advisory call in lockCallKey, in each lock mode, must negate the object (F-T-030-1204): one correct mode must not hide
  // another that collides with P.
  const callKey = byName.get(CALL_KEY);
  const callKeyText = callKey ? stripComments(callKey.text) : "";
  const advisoryCalls = (callKeyText.match(ADVISORY_CALL) ?? []).length;
  if (callKey && (advisoryCalls === 0 || advisoryCalls !== (callKeyText.match(NEGATED_PAIR_ALL) ?? []).length || A_SHARED.test(callKeyText))) {
    out.push(violation("S0-6 lockCallKey must negate the object in every lock mode and take no A key", callKey, callKey.name));
  }
  for (const segment of all.filter((candidate) => candidate.name !== CALL_KEY)) {
    const text = stripComments(segment.text);
    const call = text.search(CALL_KEY_CALL);
    if (call < 0) continue;
    const before = { ...segment, text: text.slice(0, call) };
    if (!keyFn || !reaches(before, (s) => s.name === keyFn.name)) {
      out.push(violation("S0-6 lockCallKey taken before the pair keys A and P", segment, segment.name));
    }
  }
  // S0-8 (T-029 S2a0, D-200): row-lock modes on calls. A grant takes FOR UPDATE; the consent OFF's live-call lock takes FOR KEY SHARE
  // (conflicts with every grant, never with cleanRoom); cleanRoom's lockCleanup takes FOR NO KEY UPDATE. FOR SHARE would conflict
  // with that NKU again, so it is rejected everywhere; NKU and KEY SHARE are reserved to the one function each.
  for (const segment of all) {
    for (const found of segment.text.matchAll(CALLS_ROW_LOCK)) {
      const mode = found[1]!;
      const allowed = mode === "NO KEY UPDATE" ? segment.name === "lockCleanup" : mode === "KEY SHARE" && segment.name === "lockLiveCalls" && segment.file === "consent/off.ts";
      if (!allowed) out.push(violation(`S0-8 calls row lock FOR ${mode} outside its function (grants FOR UPDATE, lockCleanup NKU, lockLiveCalls KEY SHARE, consent/off.ts)`, segment, segment.name));
    }
  }
  // S0-5 (P-static): no session-level advisory lock except the one send fence (one lock, one unlock) in media.ts;
  // transaction-scoped keys go on the transaction's own client, never the pool.
  const sites = [...sources].flatMap(([file, source]) => scanSource(file, source));
  const fence = { lock: 0, unlock: 0 };
  for (const site of sites.filter((candidate) => candidate.kind === "advisory-session")) {
    const unlock = /unlock/.test(site.text);
    const used = unlock ? ++fence.unlock : ++fence.lock;
    if (site.file !== "rooms/media.ts" || used > 1 || /_all|_shared|try_/.test(site.text)) {
      out.push({ rule: "S0-5 session-level advisory lock beyond the one media send fence", ...site });
    }
  }
  for (const [file, source] of sources) {
    const code = source.split("\n").map((text) => (/^\s*(?:\/\/|\*)/.test(text) ? "" : text)).join("\n");
    for (const found of code.matchAll(POOL_KEY)) {
      const line = code.slice(0, found.index).split("\n").length;
      out.push({ rule: "S0-5 transaction key taken on the pool, not the transaction's own client", file, line, text: found[0].replace(/\s+/g, " ").slice(0, 100) });
    }
  }
  return out;
}
