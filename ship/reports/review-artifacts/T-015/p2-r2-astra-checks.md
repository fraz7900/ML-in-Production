# T-015 Phase 2 Astra delta review, 2026-12-20

Checked the seven PR bodies and GitHub heads against T-015.30–37, the saved round-1 evidence, project rules, task, lifecycle design, review protocol and published D-112, D-113, D-117, D-118 and D-119. #100 was unchanged and excluded. D-119 covers slice size. This review makes no physical-device claims. The start, accept and capture switches remain off.

| PR | Old range | New range | Reproduction commit | Failing tests there | Fixed IDs | Open IDs | Verdict |
|---|---|---|---|---:|---|---|---|
| #88 | 04f2bd4..ce89bb8 | 04f2bd4..7deebae | 2229c31 | 6 | 701, 702, 703, 714 | 721, 725 | FAIL |
| #92 | ce89bb8..c60d670 | 7deebae..c2e8e28 | a3efa73 | 2 | 704, 709 | 724 | FAIL |
| #96 | c60d670..dd80ee6 | c2e8e28..508c1cf | 1f2f2fd | 2 | 713, 715 | — | PASS |
| #97 | dd80ee6..f2201aa | 508c1cf..c7e1c07 | e3935a7 | 1 | — | 705 not-fixed | FAIL |
| #99 | f2201aa..d354b96 | c7e1c07..f5f4e6e | bed3f28 | 4 | 706, 707, 708, 716 | 722 | FAIL |
| #101 | d354b96..27b670e | f5f4e6e..0393d35 | — | — | — | — | PASS |
| #102 | 27b670e..665a179 | 0393d35..cbb8446 | 61d9a5c | 3 | 710, 711, 712 | 723 | FAIL |

Ran git range-diff for each pair. Every existing patch matched with equality. For #101 both git diff --binary outputs have SHA-256 0ba8d32848923ede616c7a49daf130f00f2651b082b384a727d196b55f3a422c. All six original test files match byte for byte. Their tests failed first by assertion and all 18 passed at their respective heads. No deleted tests. The extra #102 ended-generation test was additive. The callScope positive fixture change is required by 712 and retains both dispatch arguments. The liveKitMedia expectation needed to follow the transferred lease, but lost exact identity coverage (722).

At cbb8446 from projects/yaarian, Node 24.21.0, npm ci --ignore-scripts, npm run typecheck, npm run lint and npm run test:m1 all exited 0. Shared 214, backend 146, mobile 965 passed in 84 suites with 10 todos. npm reported 23 moderate advisories on the unchanged lock. Registry and Expo checks needed expanded access. Full project archives superseded partial copies missing relative test fixtures.

## Independent mutations

Ran Jest serially on isolated copies of each head with the locked dependencies. All seven original mutations failed by assertion. The table gives failing tests over the original clean selection, then the failure counts for separate guard removals on p2-astra-N and the corresponding FixN suite.

| PR | Round-1 mutation | Result | Additional independent guard mutations |
|---|---|---|---|
| #88 | oweFresh to trigger | 5/44 | skip reads close 4, bypass pending verification 3, skip post-bind deadline 2, omit retired identity 3 |
| #92 | ignore longer Retry-After | 3/43 | skip success deadline 3, skip pre-active check 3 |
| #96 | disable fetch refusal | 3/7 | ignore body 5, allow path 4 |
| #97 | remove stop owner check | 3/25 | ignore stopping 2 |
| #99 | omit stopLate after mute | 2/4 | no late connect compensation 1, omit stop before unpublish 2, skip lease transfer 4, skip room check 4 |
| #101 | omit controller destruction | 6/14 | restack only |
| #102 | refresh on closed | 4/11 | omit notice generation check 1, omit stale press check 2, skip consent check 6 |

## Reproduce

In an isolated copy of each head copy the relevant p2-r2-astra-*.test.ts into projects/yaarian/apps/mobile/__tests__ and run npm test -- --runInBand p2-r2-astra from that mobile directory after locked installation and shared build. All six files together typecheck at cbb8446. Six assertions fail on the unmodified stack, two pass as mutation controls.

- 721 (#88 file) observes ended then accepting and one Accept after synchronous Block during read abort.
- 724 (#92 file) passes at 29271c6 and fails at c2e8e28. A release callback delivers A ended and B ringing. B ends with connection_error.
- 705 (#97 file) gets lease 2 in both microtask probes after successful and unconfirmed stop acknowledgments.
- 723 (#102 file) loses B's visible failure note and retry for both outcomes of A's late Block.
- For 722 and 725 use separate fresh copies. Apply the matching patch from the repository root before copying the new test. Run npm test -- --runInBand from mobile. Then add the indicated test and rerun it. Both patches also pass git apply --check at cbb8446.
- 722 (#99 file) changes only acquisition leaseId to -1. At 93b6f9c the same substitution fails liveKitMedia.test.ts line 218. At f5f4e6e all 862 tests in 73 suites pass with 10 todos. The added assertion expects the actual transfer ID and receives -1.
- 725 (725 file) removes the exception for stale ringing after acceptance. All 593 tests in 53 suites pass at 7deebae with 10 todos. The new probe observes one premature join instead of zero. It passes on the unmodified head.
