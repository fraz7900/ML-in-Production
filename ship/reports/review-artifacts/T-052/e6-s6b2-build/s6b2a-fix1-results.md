# T-052 S6b2, fix pass 1: results (2026-12-28)

## S6b2a1, `agent/T-052-s6b2a1-check`, head 45f8d5cd09038dd8a148e9f3f402ddc6dbf783b3 (pushed; both round-2 reviews passed; not to be changed)
Base: 9269e00e131e6ed92ce21462e99d5577200d266e, joined in by f3e5b051 (one conflict, `call-step.ts`).

| Point | Red commit | Repair |
|---|---|---|
| 1, F-1820 carried up | d960a40e | a6a25291 (`callNotExcusedSql`, one rule for the loop's words and `check`) |
| 11, F-T-052-1881 | 5198fb93 (check: red with the Node trace; dry-run: already passed) | 732f9b5c (pool listeners in `main.ts`) |
| 3 and 12, F-T-052-1920 and 1880 | 6c14d44c (tests only) | none needed |
| 15, F-T-052-1960 | ec86aaf6 (tests only) | none needed |
| 2, F-T-052-1924 (one database time) | f2b648cb | 19baa5f1 |
| Speed rule, JIT off (D-400) | 7d94fcef | 45f8d5cd |

Full list at 45f8d5cd: 56 files, 1221 passed; `tsc`, `eslint` clean.

### Faults, S6b2a1 (config `data/t052-s6b/s6b2a-fix1.config.mjs`)
| Fault | Red message | Counts |
|---|---|---|
| a2-account-due-by-its-day | `kind=accounts due=0 late=2` for `due=3` | 1 failed, 15 passed |
| a3-consents-not-due | `kind=consents due=2 late=1` for `due=1` | 1 failed, 15 passed |
| a4-requests-nothing | `kind=requests due=0 late=1 oldest_hours=none` | 1 failed, 15 passed |
| a5-profiles-erased-too | `kind=profiles due=3 oldest_hours=710.0` for `due=2 ... 700.0` | 1 failed, 15 passed |
| a7-friendships-with-work | `kind=friendships due=1` for `due=2` | 1 failed, 15 passed |
| profiles-count-0 | `kind=profiles due=0` for `due=2` | 1 failed, 15 passed |
| age-always-none | first line `oldest_hours=none` for `710.0` | 1 failed, 15 passed |
| late-without-state | `young row: expected [] to deeply equal [ 'erase_late' ]`; `late=0` for `late=1` | 6 failed, 46 passed |
| or-brackets-lost | `expected [ 'erase_late' ] to deeply equal []` | 1 failed, 35 passed |
| held-finished-excuses-pair | `expected [] to deeply equal [ 'erase_late' ]` | 1 failed, 35 passed |
| chat-late-on-clock | `expected [ '1', '0' ] to deeply equal [ '0', '0' ]` | 1 failed, 16 passed |

The cut-connection fault has no planted run (a transform does not reach the spawned process): its red run is commit 5198fb93.

### Speed, `erase check`, 50,000 friendships, one run each (`data/t052-s6b/report-cost2.test.ts`), before the JIT change
| State | separate, JIT on | one, JIT on | separate, JIT off | one, JIT off |
|---|---|---|---|---|
| nothing ended | 809 ms | 3748 ms | 154 ms | 270 ms |
| 10,000 pairs ended, 500 deleted | 1342 ms | 4343 ms | 650 ms | 755 ms |

## S6b2a2, `agent/T-052-s6b2a-tools`, head b3201be1e4d22614830fca660cf3e0a7121f64b7
Base: 45f8d5cd, joined in by c3ad5567. Lines since that join: 199 added, 71 deleted. After S6b2a1: 335 added, 74 deleted.

| Point | Red commit | Repair |
|---|---|---|
| 4, F-T-052-1922 (with 1882) | 5ded9942 | d03f0ff1 |
| 5, F-T-052-1923 | 6e8b4654 | ec714f72 |
| 7, 13, F-T-052-1883 | 9aedbfa4 (tests only) | none needed |
| 6, F-T-052-1921 | 99ad2fb3 | c2ed6bff |
| f6d 750, setup only (approved) | 16b15d23 | |
| 8, 14, F-T-052-1884 (README) | | b42197e9 |
| F-T-052-2000, 2010 | b3201be1 (tests only) | none needed |

### Faults, S6b2a2 (config `data/t052-s6b/s6b2a2-fix1.config.mjs`; each with FAULT LOADED, an assertion and counts)
| Fault | Red message | Counts |
|---|---|---|
| no-48h-guard (f6d 750) | `due_chats=1 due_messages=1` for `due_chats=0 due_messages=0` | 1 failed, 5 passed |
| going-without-state (live) | `kind=calls calls=2 participants=2 ...` for `calls=1` | 1 failed, 28 passed |
| going-without-one-room-work | the same; `59 minutes: ... calls=1 participants=0` for `calls=0` | 3 failed, 26 passed |
| going-with-the-hour | `kind=calls calls=2 ...` for `calls=1` (cleanup, provision, inbox, 59 minutes) | 4 failed, 25 passed |
| second-time-in-one-count | `[ 0, 0, 1, 0 ]` for `[ 0, 0, 0, 0 ]` | 1 failed, 28 passed |
| clock-ahead-without-word | `due_chats=1 due_messages=1` for `status=erase_waits_for_clock reason=c...` | 2 failed, 27 passed |
| clock-behind-with-counts | status `reason=clock_ahead` for `reason=clock_behind` | 1 failed, 28 passed |
| held-always-0 | `calls=1 participants=1 held=0` for `held=1` | 5 failed, 24 passed |
| b1-only-chats-moved | `[ 1, 1, 0, 0 ]` for `[ 1, 1, 1, 1 ]`; counts differ from what a turn erased | 3 failed, 26 passed |
| b3-consent-ops-not-counted | counts differ from what a turn erased | 1 failed, 28 passed |
| m1 (behind not said) | first line does not match `/ waiting_for_clock=true /` | 1 failed, 28 passed |
| m2 (would_move_hours 0) | first line does not match `/ would_move_hours=672\.0 .../` | 1 failed, 28 passed |
| m6 (no DISTINCT) | `kind=calls ...` does not contain ` waiting_for_room=1 ` | 1 failed, 28 passed |
| m9 (hash old at its end) | `59 minutes:` first line does not contain ` old_hashes=0 ` | 1 failed, 28 passed |
| m14 (`now()` as the time) | `expected [ Array(1) ] to deeply equal []` | 1 failed, 28 passed |
| m17 (finished in account_day) | the `account_day=` lines differ | 1 failed, 28 passed |

### F-T-052-2010, the demonstration (not committed: the same config, `beside-new-query` / `beside-old-query`)
A second connection with the old fixed name `report_cut_<command>` waits on the lock beside the cut test's child.
- New name and query: 2 passed (check and dry-run), the second connection was `answered`, `not cut`.
- Old name and query: the second connection was `cut` and the test failed. The message shown was the test's holder
  connection being not queryable (its transaction had outlived the server's time limit during the failing wait), not the
  length assertion.

## Older tests changed, all approved
`report.test.ts` 59 minutes and 30 days; `f6d.test.ts` 750 (setup only); `held=0` in the empty server's lines;
`loop-all.test.ts` live-call row (S6b2b).
