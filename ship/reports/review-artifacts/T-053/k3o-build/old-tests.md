# Older test lines changed in K3o (wording only)

Only `"The person no longer has an account"` assertions matching the new wording `"That account was closed or deleted."` were changed.

| File | Line | Old | New |
|---|---|---|---|
| `projects/yaarian/services/backend/src/staff/decisions.test.ts` | 148 | `["no_living_account", "The person no longer has an account. Nothing was done."],` | `["no_living_account", "That account was closed or deleted. Nothing was done."],` |
| `projects/yaarian/services/backend/src/staff/k3j-repro.test.ts` | 147 | `expect(out).toContain("no longer has an account");` | `expect(out).toContain("That account was closed or deleted.");` |
| `projects/yaarian/services/backend/src/staff/k3k-repro.test.ts` | 476 | `expect(out).toContain("The person no longer has an account. Nothing was done.");` | `expect(out).toContain("That account was closed or deleted. Nothing was done.");` |
| `projects/yaarian/services/backend/src/staff/k3l-fresh.test.ts` | 267 | `expect(output).toContain("The person no longer has an account.");` | `expect(output).toContain("That account was closed or deleted.");` |
| `projects/yaarian/services/backend/src/staff/k3m-sorting.test.ts` | 92 | `shown: "The person no longer has an account. Nothing was done.",` | `shown: "That account was closed or deleted. Nothing was done.",` |
| `projects/yaarian/services/backend/src/staff/k3m-sorting.test.ts` | 94 | `dropped: "The person no longer has an account.",` | `dropped: "That account was closed or deleted.",` |
