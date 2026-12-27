# Older test lines changed in K3n (wording only)

Only `"Now the ..."` assertions matching the new past-tense wording (`Right after that, ...` / `When it was read, ...`) were changed. Everything else each test asserts stays identical.

| File | Line | Old | New |
|---|---|---|---|
| `projects/yaarian/services/backend/src/staff/bio.test.ts` | 105 | `expect(screen).toContain("Now the bio has other text.");` | `expect(screen).toContain("Right after that, the bio had other text.");` |
| `projects/yaarian/services/backend/src/staff/decisions.test.ts` | 166 | `expect(screen).toContain("Now the person is banned.");` | `expect(screen).toContain("Right after that, the person was banned.");` |
| `projects/yaarian/services/backend/src/staff/decisions.test.ts` | 201 | `["unsure", "Now the report is not closed."]` | `["unsure", "Right after that, the report was not closed."]` |
| `projects/yaarian/services/backend/src/staff/decisions.test.ts` | 235 | `expect(screen).toContain("Now the report is not preserved.");` | `expect(screen).toContain("Right after that, the report was not preserved.");` |
| `projects/yaarian/services/backend/src/staff/k3i-repro.test.ts` | 99 | `expect(unknownClose).toContain("no code was made");` | `expect(unknownClose).toContain("No code was made.");` |
| `projects/yaarian/services/backend/src/staff/k3j-repro.test.ts` | 146 | `expect(out).not.toContain("Now the bio has other text.");` | `expect(out).not.toContain("Right after that, the bio had other text.");` |
| `projects/yaarian/services/backend/src/staff/k3k-repro.test.ts` | 234 | `expect(output).toContain("Now the bio has the same text.");` | `expect(output).toContain("Right after that, the bio had the same text.");` |
| `projects/yaarian/services/backend/src/staff/k3k-repro.test.ts` | 378 | `expect(out).toContain("Now the bio has other text.");` | `expect(out).toContain("When it was read, the bio had other text.");` |
| `projects/yaarian/services/backend/src/staff/k3k-repro.test.ts` | 477 | `expect(out).not.toContain("Now the bio is empty.");` | `expect(out).not.toContain("When it was read, the bio was empty.");` |
| `projects/yaarian/services/backend/src/staff/k3k-repro.test.ts` | 510 | ``expect(out).toContain(`Now the person is suspended. Reason: spam. Until: ${until.slice(0, 16).replace("T", " ")} UTC.`);`` | ``expect(out).toContain(`Right after that, the person was suspended. Reason: spam. Until: ${until.slice(0, 16).replace("T", " ")} UTC.`);`` |
| `projects/yaarian/services/backend/src/staff/k3l-fresh.test.ts` | 284 | `expect(output).toContain("Now the bio is empty.");` | `expect(output).toContain("Right after that, the bio was empty.");` |
| `projects/yaarian/services/backend/src/staff/k3m-rule.test.ts` | 85 | `expect(reportScreens[1]).toContain("Now the bio has other text.");` | `expect(reportScreens[1]).toContain("Right after that, the bio had other text.");` |
| `projects/yaarian/services/backend/src/staff/k3m-rule.test.ts` | 88 | `expect(reportScreens[2]).not.toContain("Now the bio has other text.");` | `expect(reportScreens[2]).not.toContain("Right after that, the bio had other text.");` |
| `projects/yaarian/services/backend/src/staff/k3m-rule.test.ts` | 106 | `expect(reportScreens[1]).toContain("Now the bio has other text.");` | `expect(reportScreens[1]).toContain("Right after that, the bio had other text.");` |
| `projects/yaarian/services/backend/src/staff/k3m-rule.test.ts` | 109 | `expect(reportScreens[2]).not.toContain("Now the bio has other text.");` | `expect(reportScreens[2]).not.toContain("Right after that, the bio had other text.");` |
| `projects/yaarian/services/backend/src/staff/k3m-rule.test.ts` | 122 | `expect(barsScreens[1]).toContain("Now the person is active.");` | `expect(barsScreens[1]).toContain("Right after that, the person was active.");` |
| `projects/yaarian/services/backend/src/staff/k3m-rule.test.ts` | 124 | `expect(barsScreens[2]).not.toContain("Now the person is active.");` | `expect(barsScreens[2]).not.toContain("Right after that, the person was active.");` |

*(Unchanged note: `k3l-fresh.test.ts:189` failed once with HTTP 400 on a random `newOpaqueId`-derived handle containing `-`, a pre-existing flake outside K3n.)*

## Changes to K3n reproductions after the red commit (`bd8df66d`)
- `k3n-repro.test.ts` `761`: switched from counting `"No decision about it is made here."` across the whole page (which also matches the table row label `"Your own account. No decision about it is made here."` in `screens.ts:58`) to counting notice lines starting with `"That is"` or `"No decision"`, matching the Opus probe (`k3m-o/said.probe.test.ts:30`).
- `k3n-repro.test.ts` `781`: replaced random `new_${randomUUID().slice(0, 6)}` handle (rejected with HTTP 400 by handle validation) with valid handle `"newname1"`, and narrowed `made.answer !== "done"` with an explicit throw for TypeScript.

## Audit of changed `not.toContain` lines
- `k3j-repro.test.ts:146`: types `empty` after confirmation -> hits `stateLine` (`decisions.ts:190`) -> could say `"Right after that, the bio had other text."` (matches).
- `k3k-repro.test.ts:477`: presses `e` before confirmation -> hits `emptyFromOutcome` (`decisions.ts:356`) -> could say `"When it was read, the bio was empty."` (updated above).
- `k3m-rule.test.ts:88`: types `empty` after confirmation -> hits `stateLine` (`decisions.ts:190`) -> could say `"Right after that, the bio had other text."` (also asserted positively on line 85; matches).
- `k3m-rule.test.ts:109`: types `empty` after confirmation (lost reply) -> hits `stateLine` (`decisions.ts:190`) -> could say `"Right after that, the bio had other text."` (also asserted positively on line 106; matches).
- `k3m-rule.test.ts:124`: types `lift` after confirmation -> hits `stateLine` (`decisions.ts:181`) -> could say `"Right after that, the person was active."` (also asserted positively on line 122; matches).
