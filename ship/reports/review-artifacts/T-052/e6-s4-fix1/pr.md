# Make consent erasure completion atomic

- **F-T-052-1340** Check for any remaining pair consent data or fields under the same transaction and locks before returning `erased` or `nothing_left`. Roll back and return `not_due` when work remains. Each destructive statement still checks whether it is due.
- **F-T-052-1341** Require the lock-wait chain to connect the test's holder and both operation sessions.
- **F-T-052-1342** Use a distinct inner alias so the work predicate accepts an outer alias of `t`.

The first commit reproduces all three findings with eight assertions, including clock retreats before the operation and writer batches. The repair is in the second commit.

The focused S4 suite passed all 20 tests. All three in-memory faults loaded and failed assertions.

The erase, consent, and lock-site suites passed across 57 files with 921 tests passed and 3 skipped. The lock scan found zero violations. Workspace typecheck and lint passed.

| Fault | Failed clock cases |
| --- | ---: |
| Omit the remaining-work query | 6 |
| Gate that query on whether the pair is due | 6 |
| Return `not_due` without rolling back | 3 |
