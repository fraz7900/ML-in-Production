# F-T-025-302 (MINOR, new): §1.4 lets the audit row and the threat-model entry slip out of T-025.3b

Design check (not executed). Review of PR #52 at db3c70f, `finish-on-ineligibility.md` line 162 and §7 line 455.

## Evidence

- Brief `tasks/T-025.fix2.md`: "103 must land with T-025.3b, including the threat-model entry".
- The doc, line 162: "If this pushes T-025.3b over about 400 lines, items 5 and 6 become T-025.3c". §7's T-025.3b row
  repeats "(5-6 may split to 25.3c)".
- Item 6 is the `docs/threat-model.md` entry for a new principal that can change asset 4 (`docs/threat-model.md:12`).
  The threat model's own rule (lines 3-5) is to update it in the same PR as the rule change. Item 5 is the audit row:
  without it there is no record of who suspended, banned or reactivated an account.
- So the 3b route could merge and deploy, with its startup rule requiring the admin config, while the threat model
  has no entry and status changes leave no record, until a later 3c.

## Proposed fix (one sentence in the T-025.3b brief)

Keep item 6 (a doc-only change of a few lines) in T-025.3b in every case. If item 5 moves to 3c, then 3b must not
deploy outside development and test until 3c merges: the startup rule refuses `ADMIN_LISTEN_PORT` outside
development and test until then, or 3b and 3c merge together.

## Test sketch

A3d(e), T-025.3b: with `DEPLOY_ENV=production` and the admin config set, startup refuses until the audit table
migration exists (only if item 5 is split off). The orchestrator's acceptance check: the 3b PR diff touches
`docs/threat-model.md`.
