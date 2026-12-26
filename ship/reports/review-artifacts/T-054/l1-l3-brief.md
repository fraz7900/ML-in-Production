# T-054 L1 to L3: the app's new look

Spec: `tasks/T-054.md` in the main checkout (`/home/fraz79/projects/paseo-trial-repo`, read only). Pictures: `data/mvp/look-a/` there (local, never into the repository): `look-A.jpg`, `sheet-1.jpg`, `sheet-3.jpg`, `sheet-4.jpg`, `sheet-9-dark.jpg`, `design-style.md`. **They show the style, not the features.** Not approved and not to be built: "Suggest a time", the topic card in a call, a "Home" tab, "Later", topics, clubs, voice, a name or logo, "3 conversations so far", "Evenings". What the app does, says and asks stays exactly as it is.

**Branches, stacked:** `agent/T-054-l1-theme` from `33f847da` (A7g2), then `agent/T-054-l2-around`, `agent/T-054-l3-people`. Another builder changes the behaviour of the search and of the return to the app at the same time (A7h: `DiscoveryScreen.tsx`, `SignedInApp.tsx`, `useResync.ts`, the walk): in L1 touch only styles there; I tell you when to merge it, before L3.

**Values**

| | Light | Dark |
|---|---|---|
| Page | `#FFF6F0` | `#1C1411` |
| Tile, field | `#FFFFFF` | `#2A201C` (choose so that text on it passes) |
| Text / grey text | `#1D1B1A` / `#6E6863` | near white / a grey that passes 4.5 to 1 |
| Action (buttons, links, active tab) | `#B8431F`, text on it white | `#FF9A76`, text on it `#1C1411` |
| Chip of an interest | `#F6C35B`, text `#1D1B1A` | the same |
| End, delete | `#C62828` | a red that passes |

Corners: tiles 24, buttons and chips fully round. Spacing 8, 16, 24, 32. Type: the phone's own font, 28 bold for the title, 20 for a tile's heading, 16 text, 13 small. One main button on a screen (filled, round), the second as plain coral text. White tiles without outlines or heavy shadows. Where no action is dangerous, no red. A person stands as a circle with the first letter of the name, in a quiet tint of the page.

## L1 the theme and the basic parts
1. `src/ui/theme.ts`: all values, light and dark, by name of their use ("page", "tile", "text", "action"), nothing else. The phone's setting decides (`useColorScheme`), also while the app is open. `app.json` says `userInterfaceStyle: automatic` already; on Android that needs a native package that is not installed: find out what really happens on Android without it, say it, and do NOT add a package.
2. `ui/kit.tsx`: Screen, Button (its four kinds), Field, Notice, Chip, Row in the new look; new: Tile, PersonCircle. The status bar's letters fit the ground.
3. All fixed colours in the other files (`PracticeCard`, `PracticePart`, `ReportWords`, `SafetyNotices`, the styles of `SignedInApp`, `CallOverlay`, and so on) come from the theme.
4. The tests of the spec: no colour outside the theme, contrast worked out, touch height.
5. **A picture book for the user:** a small script, only for development, that draws every screen of the walk into one HTML file with the real styles, light and dark, so that the user can look at it in a browser without a phone (`data/look-a/book.html`, never committed; the script may be). If the way from React Native styles to HTML takes more than about 100 lines, tell me and leave it.

## L2 around the app
Registering (with the code), profile setup, settings with sign-out and delete, the questions, suspended, "please update", deletion, unreadable storage. One idea for each screen, one main button, space around it.

## L3 people
The tabs' row, search with its results as tiles, the profile, requests, friends, the chat (own messages on the action colour at the right, the other's on a tile at the left, the time small), the report form, the notices.

**Must stay:** labels and roles for screen readers, the order of reading, live regions, focus, every guard against double taps, "nothing drawn beneath a cover", the empty live line's place. Colour is never the only sign (an error also says so in words). With the letters at twice the size nothing is cut and every button can be reached.

About 350 lines each with tests; past 420 cut. Edits only with the edit tool, no `perl`, no `sed`, no heredoc; output files only in `data/`. Every screen drawn with the real React, light and dark. Checks, commands and the way to finish as in `T-048/a6-fix-brief.md`; the full app run (`npm test -w @yaarian/mobile -- --maxWorkers=4`) once at the end of each slice. Texts `data/pr-t054-l1-body.md` and so on, with what you were not sure of in the pictures. Push each slice when it is done and tell me; go on without waiting, except before L3.
