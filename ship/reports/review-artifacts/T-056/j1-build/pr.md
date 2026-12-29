test: stricter tests of file giving (T-056 J1)

Tests only, on the join `0b5284e1f`; head `0bc22b5ad76deae4a2b07051416c53f5d0a72fbe`. No product code, no new package.
`give.test.ts` +69 -15, `files-off.test.ts` +3 -4.

Closes F-T-056-560, 561, 562, 570, 571, 572, 573, 574 and 600. F-T-056-471 is not part of it.

Checks: shared build, typecheck and lint pass; `give.test.ts`, `files-off.test.ts` and `take.test.ts` 42 of 42;
`give.test.ts` 22 of 22 five times in a row. Planted faults: see `table.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
