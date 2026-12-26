| Fault | Loaded in | Result |
|---|---|---|
| refresh | screens/DiscoveryScreen.tsx | ● 640=631 (052): a dropped page does not swallow a due refresh › runs reread() when a dropped Show more page arrives with refreshDue set |
| busy | screens/DiscoveryScreen.tsx | survived |
| seq | viewmodel/askedRequests.ts | ● 7. u7: a list started before send answered and resolving after does not wipe memory › keeps remembered hello when an older pre-answer list resolves after send succeeds |
| notify | viewmodel/askedRequests.ts | ● F-T-054-136/121 & p13: conflict copy matches incoming, neutral, and closes open question list |
| tap | screens/ProfileScreen.tsx | ● F-T-054-73: after sending in this sign-in, reopening hides offers while list is still loading |
| fail | screens/ProfileScreen.tsx | ● F-T-054-137, 138, p6, p11: error replaced on standing request, accepted stays hidden, decline clears sent, question 106 |
| accepted | screens/ProfileScreen.tsx | survived |
| flight | viewmodel/askedRequests.ts | ● 73=146 & 147 (054): remember at tap, forget on non-conflict failure, hide beneath incoming/accepted › 146: remembers immediately on tap and forgets on non-conflict failure |
| scope | SignedInApp.tsx | ● 3. 73: askedRequests lives as long as the scope, not the drawn app › keeps remembered request across SignedInApp remount in the same scope and clears on scope.close() |
| sender | screens/ProfileScreen.tsx | ● 2. 73=146: every open profile observes failure of an in-flight hello › restores hello on a second open profile when the in-flight send fails |
| reset | session/authController.ts | ● 662=692 (048): status question from an older sign-in never swallows doubt on the new sign-in › re-asks with the new sign-in's token when the old sign-in's question ends |
| settle | session/authController.ts | survived |
| overlap | session/authController.ts | survived |
| signout | session/authController.ts | ● 700=694 (048): signOut() ends the doubt and leaves no timer › cancels the armed doubt retry timer on signOut() |
| close | viewmodel/safetyOutbox.ts | ● 579 (048): Close at a card or ended call keeps every other kept text of that person › gives up only the card's own text and matching fallback, keeping m1 and m2 |
| panel | ui/ReportPanel.tsx | survived |
| fallback | viewmodel/safetyOutbox.ts | survived |
| live | SignedInApp.tsx | ● 690 & 691 (048): late thanks shows once after another form closes and is live › 690 & 691: keeps late thanks queued while another form is open, shows it live once closed |
| thanks | SignedInApp.tsx | ● 690 & 691 (048): late thanks shows once after another form closes and is live › 690 & 691: keeps late thanks queued while another form is open, shows it live once closed |
