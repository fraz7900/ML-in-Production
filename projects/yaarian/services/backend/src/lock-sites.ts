// T-029 S0a: static lock-site scan (docs/lock-coupling-design.md section 1 inventory and the P-static rule).
// Test-only: lists explicit row locks, advisory locks, the account-lock helpers, and the UPDATEs that take an
// implicit FOR NO KEY UPDATE on a row two friends share. S0a only reports the S0 rules; S0b enforces them.
export type LockKind = "row-lock" | "advisory-session" | "advisory-xact" | "helper-call" | "implicit-update";

export interface LockSite { file: string; line: number; kind: LockKind; text: string }
export interface RuleViolation { rule: string; site: LockSite | { file: string; line: 0; text: string } }

const PATTERNS: Array<[LockKind, RegExp]> = [
  ["row-lock", /\bFOR (?:NO KEY UPDATE|UPDATE|KEY SHARE|SHARE)\b/],
  ["advisory-session", /\bpg_(?:try_)?advisory_(?:lock|unlock)(?:_shared)?\(/],
  ["advisory-xact", /\bpg_(?:try_)?advisory_xact_lock(?:_shared)?\(/],
  ["helper-call", /\b(?:lockAccounts|lockFriendship|lockActiveFriendship|activeFriendship|lockCall)\(/],
  ["implicit-update", /\bUPDATE (?:friendships|accounts)\b/],
];

export function scanSource(file: string, source: string): LockSite[] {
  return source.split("\n").flatMap((text, index) => {
    if (/^\s*(?:\/\/|\*)/.test(text) || /\bfunction \w+\(/.test(text)) return [];
    return PATTERNS.filter(([, pattern]) => pattern.test(text))
      .map(([kind]) => ({ file, line: index + 1, kind, text: text.trim().slice(0, 100) }));
  });
}

// The S0 rules of the design (section 3, "Membership fence first" and P-static). Each returns what still violates it.
export function s0Violations(sites: LockSite[], sources: ReadonlyMap<string, string>): RuleViolation[] {
  // Membership transitions: request create, request respond and block (the route that owns the call site).
  const membership = new Set(["/v1/friend-requests", "/v1/friend-requests/:id/actions", "/v1/blocks"]);
  const routeOf = (site: LockSite) => (sources.get(site.file) ?? "").split("\n").slice(0, site.line).reverse()
    .map((text) => /app\.(?:get|post|put)\("([^"]+)"/.exec(text)?.[1]).find(Boolean);
  return [
    ...sites.filter((site) => site.kind === "advisory-session" && site.file !== "rooms/media.ts")
      .map((site) => ({ rule: "S0-5 session-level advisory lock outside the media send fence", site })),
    ...sites.filter((site) => site.kind === "helper-call" && /lockAccounts\(/.test(site.text) && membership.has(routeOf(site) ?? ""))
      .map((site) => ({ rule: "S0-2 block, request create and respond take P X, not account FU", site })),
    ...(/pg_advisory_xact_lock_shared\(/.test(sources.get("db.ts") ?? "") ? [] : [{
      rule: "S0-1 the pair helper takes A shared and P shared before its account FU",
      site: { file: "db.ts", line: 0 as const, text: "no pg_advisory_xact_lock_shared in db.ts" },
    }]),
  ];
}
