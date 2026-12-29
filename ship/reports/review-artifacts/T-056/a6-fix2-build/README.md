# T-056 A6, repair pass 2: build evidence

Heads (pushed): parts `55226b1c8` (unchanged), stage `68d8cd96b`, ends `8dc3b090d`, top `5c219d065`.
In the product code two comments changed in `files/receive.ts`; everything else is test code.

## Checks
| Head | Tests | Typecheck | Lint |
|---|---|---|---|
| stage | 195/195 | 0 | not run (run at the top) |
| ends | 226/226, 15 files | 0 | not run (run at the top) |
| top | 376/376, 19 files | 0 | 0 |

`src/files/receive.test.ts` at the top, five times in a row: 62/62 each time.
The ends run was on the tree of `ea7a8140a`; `8dc3b090d` is an empty commit on it.
Not run: the full backend suite.

## Planted faults (`faults.mjs`, changes made while loading, never committed)
| Fault | Result |
|---|---|
| 620-no-look-after-sign-in | red: expected [ 1, +0 ] to deeply equal [ +0, +0 ] |
| 620-no-look-after-profile | red: expected [ 1, 1 ] to deeply equal [ 1, +0 ] |
| 620-no-look-after-tries | red: expected [ 2, 1 ] to deeply equal [ 1, 1 ] |
| 620-no-look-after-key | red: expected [ 3, 1 ] to deeply equal [ 2, 1 ] |
| 620-no-look-after-sum | red: expected [ '{"error":"files_full"}\n' ] to deeply equal [] |
| 621-each-asks-its-own | red: expected 3 to be 2 |
| 622-looks-and-catch | red: expected [ 1, 1 ] to deeply equal [ +0, +0 ] |
| 521-left-phone-look-only | green, as expected: admission itself refuses a phone that left |
| 521-left-phone-admission-and-look | red: expected [ 1, [], +0, +0 ] to deeply equal [ +0, [], +0, +0 ] |
| 632-no-restore | red: the planted failure, then "a spy left behind: expected true to be false" |
| 632-with-restore | only the planted failure |
| 630-other-try-new-check | green: another person's try is not counted |
| 630-other-try-old-check | red: expected [ 1, 1 ] to deeply equal [ 1, +0 ] |
| 623-slow-sign-in | green (both timed tests) |
| 623-slow-sign-in-old-time | red: Test timed out in 15000ms |
| 631-slow-person-new | green |
| 631-slow-person-old | red: expected 2217 to be less than 2000 |
| 527-end-after-stage | red: expected 3008 to be less than 2000 |

## Which test holds what (D-610)
- The look after the sign-in is held by the "sign_in" case of "goes no further when its time is over after %s".
- "asks nothing further for a phone that left while the sign-in waited for a connection" holds the outcome. Admission
  refuses a phone that left, so it turns red only when that refusal and the look are both taken out.

No case of the proposed tests made an existing test superfluous; none was removed.
