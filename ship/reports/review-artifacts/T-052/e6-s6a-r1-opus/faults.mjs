// My own faults; none of them stands in the tables of pr-1.md or pr-2.md.
const last = "safety/erase/last-step.ts";
export const faults = {
  // S6a1
  bothErased: { file: last, from: "WHERE a.id IN (${friendship}.account_a, ${friendship}.account_b) AND a.profile_erased_at IS NOT NULL)`",
    to: "WHERE a.id = ${friendship}.account_a AND a.profile_erased_at IS NOT NULL)`" },
  anyProfile: { file: last, from: "WHERE a.id IN (${friendship}.account_a, ${friendship}.account_b) AND a.profile_erased_at IS NOT NULL)`",
    to: "WHERE a.profile_erased_at IS NOT NULL)`" },
  pairShared: { file: last, from: 'await lockPairKeys(db, [pair.account_a, pair.account_b], "exclusive");',
    to: 'await lockPairKeys(db, [pair.account_a, pair.account_b], "shared");' },
  removedOnly: { file: last, from: "AND f.chat_erased_at IS NOT NULL AND NOT EXISTS",
    to: "AND f.removed_at IS NULL AND f.chat_erased_at IS NOT NULL AND NOT EXISTS" },
  waitsAsNothing: { file: last, from: '[friendshipId]) ? "waits" : "nothing_left";', to: '[friendshipId]) ? "nothing_left" : "waits";' },
  // S6a2
  firstKeyOnly: { file: last, from: `.filter(([link]) => link.endsWith(" → accounts(id)")).map(`,
    to: `.filter(([link]) => link.endsWith(" → accounts(id)")).slice(0, 1).map(` },
  andForOr: { file: last, from: '].join(" OR ");', to: '].join(" AND ");' },
  accountKeyShared: { file: last, from: 'if (!await lockAccountForStatus(db, accountId)) return "not_due";',
    to: 'await lockPairKeys(db, [accountId], "shared");' },
  stampFromClosing: { file: last, from: "SET erased_at = statement_timestamp()", to: "SET erased_at = a.closed_at" },
  codeInTimeCounts: { file: "auth/invitations.ts", from: "statement_timestamp() - interval '25 hours')`", to: "statement_timestamp() - interval '23 hours')`" },
  hashExpiredOnly: { file: "safety/erase/ended.ts", from: "AND e.sign_in_hash IS NOT NULL)`",
    to: "AND e.sign_in_hash IS NOT NULL AND e.sign_in_kept_until > statement_timestamp())`" },
  partialIndex: { sql: "047_account_reference_indexes.sql", from: "ON messages (sender);", to: "ON messages (sender) WHERE sent_at > '2020-01-01';" },
  secondColumn: { sql: "047_account_reference_indexes.sql", from: "ON consents (account_id);", to: "ON consents (friendship_id, account_id);" },
};
