# T-054 F9 · Profile hello status

Head `031918e83f76e9ace10439eedff4b9bf8e3a4dfd` on `agent/T-054-f9-profile-lines`.

- `ProfileScreen.tsx` clears the friendship's neutral line when a newer list removes the friendship, keeps the neutral reply to a refused send, and replaces a failed hello's retry line when the list shows a friendship.
- `askedRequests.ts` records the highest read-start number for list confirmations. Finishing a send still takes a new number.
- `f9ProfileLines.test.ts` adds eight regression checks.

## Red to green

| Finding | Assertion that failed on the test-only commit | Clean result |
| --- | --- | --- |
| 220 | The neutral line was still present beside the restored offer, both after an initially accepted list and after pending became accepted. | Both pass. The refused-send line also survives an empty list. |
| 221 | The accepted list left the retry error where the neutral line should appear. | Pass. |
| 200 | An older empty read restored the offer, a newer empty read could not clear an accepted confirmation, and an intermediate empty read cleared two pending confirmations. | All three pass. A newer empty read still clears a pending confirmation. |

## Planted faults

Jest ran serially with its cache off. Each log contains the load mark from the mutated module and the failing assertion.

| Fault | Assertion that caught it |
| --- | --- |
| 220 · Keep the friendship line | Both friendship-ending cases still showed the neutral line. |
| 221 · Keep a failed hello's error | Accepted profile lacked the neutral line. |
| 200 · Omit the pending confirmation's read number | The older empty read restored the offer. |
| 220 · Clear the refused-send reply too | The empty list erased the neutral reply to the tap. |
| 200 · Number pending confirmations on arrival | A newer empty read could not restore the offer. |
| 200 · Overwrite the highest read number | An intermediate empty read erased the confirmed request. |
| 200 · Number friendship confirmations on arrival | A newer empty read could not restore the offer. |

Typecheck, lint, and 306 tests across 21 nearby suites passed. The full app suite and repo-wide gate were not run. Logs and the fault runner are in `data/f9/`.
