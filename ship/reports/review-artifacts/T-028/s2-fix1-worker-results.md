# T-028 slice 2 fix pass 1

Draft PR #83 covers D-106 at `05e9730b438bbf3c9d8be42518af5dff41fd1f37`. The first tests-only push at `c90e03a` failed all 19 new tests. The F-T-028-901 test at `ac2235e` also failed against the pre-feature backend.

The final Milestone 1 suite passed 136 backend, 266 shared and 250 mobile tests, with 15 mobile TODOs. Root checks passed 83 tests with one optional GPU skip. npm install from the lockfile, typecheck and lint passed.

Run the adjacent Python script from the repository root with `YAARIAN_DB_TESTS=1`, the locked npm dependencies installed and the local test stack running. The script applies each mutation independently and restores the original file before moving on. It requires the expected assertion failure count and rejects timeouts.

| Findings | Mutation | Assertion failures |
| --- | --- | ---: |
| 301, 601, 602 | Advance watermark from the queued job before checking socket eligibility | 5 |
| 302, 606 | Return revision 4 without persisting confirmation | 2 |
| 603 | Ignore the viewer write stamp when dispatching a queued mutual offer | 1 |
| 604 | Suppress the writer's echo while returning the PUT offer | 1 |
| 302, 605 | Remove the still-mutual projection check while retaining the viewer write stamp | 1 |
| 607 | Advance watermark from a mutual GET snapshot | 2 |
| 901 | Drop a still-current friend offer after a generation change | 1 |

The unfriend schedule exercises the persisted retirement marker and confirms that a new friendship ID starts at revision 1. The block schedule invokes the block endpoint.
