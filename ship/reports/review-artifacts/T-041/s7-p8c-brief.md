# T-041 S7 P8c: the switch "practice requests" in Settings (still behind the big switch)

Everybody can decide not to be asked for practice calls. The server has the setting (S6e1: `PUT /v1/me/practice`, `requestsOn` in the own state); the app does not know it yet.

**Read:** the contract `packages/shared/src/talk.ts` at `10c9219c` (`PracticeOwnState`, `PracticeSettings` with their comments: they are the rules); `pr-t041-s6e1-body.md`; the plan `t041-s7-screens-design.md` 1.3, 5, 10; how the Settings of today save "receive calls" (`screens/NotYet.tsx` `SettingsHome`, the consent sync and its texts); `pr-t041-s7-p6b2-body.md`, `-p8-body.md`.

**Branch:** new `agent/T-041-s7-p8c-requests-switch` from your P6d `f185764e`. **First commit:** the ordinary merge of `10c9219c` (the whole server part), nothing else in it; from then on this branch is the joined trunk of app and server. Then `npm run build:shared`; the app's fixtures of the own state need `requestsOn`.

1. The own state keeps `requestsOn`; a reply without it (an older server) counts as unknown: no switch is shown, everything else works.
2. In Settings, only when practice screens are on and the state is known: one switch, "Practice requests", with one sentence: "Others can ask you for a practice call. Friends can still call you when this is off." Shown with `ready` and `email_not_confirmed`; not with `practice_off`.
3. A tap sends one `PUT`; while it is under way the switch shows the new position and cannot be tapped twice; a failure puts it back with today's text for a setting that was not saved; no answer: read the state, then show what the server says. The newest answer counts (F-T-041-2408).
4. Off changes nothing about a card that is already shown.
5. Tests, one deliberate fault for each promise; the switch off means no request and no text.

About 180 lines without the merge, past 260 tell me. Checks: the app fully once, the shared package, the backend's `talk/settings` test and typecheck once (the merge); no full backend suite. Commands as before. Text `data/pr-t041-s7-p8c-body.md`. The repository is public: no personal or device details in commits and texts.
