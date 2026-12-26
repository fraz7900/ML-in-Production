|Fault|Module|Selected suites|Result|
|---|---|---|---|
| tab | SignedInApp.tsx | a7rSearchProfile | survived |
| back | screens/ProfileSetupScreen.tsx | a7rSearchProfile | F-T-055-206: hardware Back in the same turn as Save waits during save |
| older | SignedInApp.tsx | p2LandByAnswer | P2 (ordinary 1 friend): chat opened from accept answer is NOT gone while second read is held or after it arrives |
| later | SignedInApp.tsx | p2LandByAnswer | P2 (stale pre-accept read vs fresh post-accept read): pre-accept read without friend is not gone; post-accept read without friend is gone |
| noQuestion | screens/RequestsScreen.tsx | p2LandByAnswer | survived |
| noCover | SignedInApp.tsx | p2LandByAnswer | survived |
| landing | SignedInApp.tsx | a7rSearchProfile | survived |
| forget | screens/ProfileScreen.tsx | a7rSearchProfile | F-T-054-73: after sending in this sign-in, reopening hides offers while list is still loading |
| reset | SignedInApp.tsx | a7rSearchProfile | survived |
| scale | SignedInApp.tsx | a7rSearchProfile | F-T-054-75: tab words cap maxFontSizeMultiplier at 1.3 |
| incoming | screens/ProfileScreen.tsx | a7rSearchProfile | F-T-054-136/121 & p13: conflict copy matches incoming, neutral, and closes open question list |
| stale | screens/ProfileScreen.tsx | a7rSearchProfile | F-T-054-73 (p2, p7, p8): an old list that resolves after send or conflict does not bring offers back |
| conflict | screens/ProfileScreen.tsx | a7rSearchProfile | F-T-054-136/121 & p13: conflict copy matches incoming, neutral, and closes open question list |
| decline | screens/ProfileScreen.tsx | a7rSearchProfile | survived |
| cursor | screens/DiscoveryScreen.tsx | a7rSearchProfile | survived |
| refresh | screens/DiscoveryScreen.tsx | a7rSearchProfile | survived |
| newest | screens/DiscoveryScreen.tsx | a7rSearchProfile | F-T-052-536: refresh waits while Show more is still out after an earlier Browse finishes |
| proof | session/authController.ts | a7s.* | F-T-048-565, 662, 663: single proof-count rule and doubt re-check › 565: accepted connection (no intervening bar) raises proof count; old 403 does not bar and asks status immediately |
| coalesce | session/authController.ts | a7s.* | survived |
| repeat | session/authController.ts | a7s.* | F-T-048-565, 662, 663: single proof-count rule and doubt re-check › 663: unanswered doubt check retries after 5 s and 15 s, then stops, and a fresh 403 after a lift bars at once |
| laterDoubt | session/authController.ts | a7s.* | 1. doubtSince: an older in-flight active answer never ends a doubt raised after it was sent › still asks a new accountStatus after an in-flight active answer finishes (without connectionAccepted) |
| draft | viewmodel/safetyOutbox.ts | a7s.* | F-T-048-579: drafts are keyed by person, place, and message › person report success does not clear another message form's draft, and editing m2 leaves person draft intact |
| clear | viewmodel/safetyOutbox.ts | a7s.* | survived |
| notice | SignedInApp.tsx | a7s.* | survived |
| block | ui/ReportPanel.tsx | a7s.* | F-T-048-628 & 681: ReportPanel Block question live region and synchronous double-Block lock › 681: two synchronous activations of red Block send only one POST |
| touch | viewmodel/practiceCard.ts | a7s.* | F-T-052-517: touch begun in guard lasts until ALL fingers end on the same card › refuses Yes when finger 1 started in guard, timer expired, and finger 2 arrived before finger 1 lifted |
| silent | screens/ChatScreen.tsx | a7s.* | survived |
| pending | hooks/loaderStore.ts | a7s.* | F-T-052-519 & 456: LoaderStore silent failure rules › 519: silent failure ending last does not hide a non-silent failure that happened while both were out |
