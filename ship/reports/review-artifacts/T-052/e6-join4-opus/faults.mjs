// Faults where the joined sides meet. `tests` is what is run for each.
const S = "src/safety/erase/";
export const faults = {
  // S4 x S6a1: the shared condition forgets the columns of the friendship row.
  workWithoutColumns: { file: "safety/erase/consent-step.ts",
    from: "  columnsLeftSql(friendship),\n].join(\" OR \")})`;", to: "].join(\" OR \")})`;",
    tests: [`${S}last-step.test.ts`, `${S}last-step-finish.test.ts`, `${S}consent-step.test.ts`] },
  // S4 x S6a1: the inner name is the bare step's own outer name.
  innerNameF: { file: "safety/erase/consent-step.ts",
    from: "FROM ${table} consent_erase_row WHERE consent_erase_row.friendship_id", to: "FROM ${table} f WHERE f.friendship_id",
    tests: [`${S}last-step.test.ts`, `${S}last-step-finish.test.ts`, `${S}consent-step.test.ts`] },
  // S5 x S6a1: only calls that are ready count as work, so the bare step meets a call that is still in use.
  workReadyCallsOnly: { file: "safety/erase/call-step.ts",
    from: "WHERE ${friendCalls(`${friendship}.id`)})`;", to: "WHERE ${friendCalls(`${friendship}.id`)} AND ${ready})`;",
    tests: [`${S}last-step.test.ts`, `${S}last-step-finish.test.ts`, `${S}call-step.test.ts`] },
  // S5 x S6c: S5's "asked again" compares with the size of the batch, which S6c's second try changes.
  recheckByBatchSize: { file: "safety/erase/call-step.ts",
    from: "if (deleted.rowCount !== rows.length) throw", to: "if ((deleted.rowCount ?? 0) < Math.min(batchSize, rows.length - 1)) throw",
    tests: [`${S}call-step.test.ts`, `${S}last-step.test.ts`] },
  // S5 x S6c: the second try no longer goes through the step's key.
  secondTryNoKey: { file: "safety/erase/call-step.ts",
    from: "if (!await lockErasePair(db, friendshipId)) return", to: "if (batchSize > 1 && !await lockErasePair(db, friendshipId)) return",
    tests: [`${S}call-step.test.ts`, "src/lock-sites.erase-key.test.ts", "src/lock-sites.test.ts"] },
};
