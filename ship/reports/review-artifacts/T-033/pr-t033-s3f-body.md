## T-033 S3f: block and report messages side by side, and three small gaps (app only)

Stacked on S3e (`ef354c3e`). No new texts, no packages, no changes to `packages/shared` or the server.

- **561:** the Report/Block controls on chat, profile and call have a line for the block and a line for the report, block first. Starting or finishing one leaves the other. Each line is a polite live region (Android); on iOS a changed text is announced once, and only while the screen still shows that person.
- **601:** a refused report that an equal, later one got through since is ignored: no success is announced again, so a newer failure is kept. `block.applied` works as before.
- **602:** "Try again" sends what the box holds and replaces only that very request (`started(request, { replacesOlder: false })`). Only a new report from the panel replaces an older one with another reason.
- **683:** a test that a report without a message stays beside one with a message.
- **562:** registration and the catalog load wait at most 10 seconds for the body of a 401, then fail like a lost connection. Nothing is asked of the server.

No existing test was changed. New tests: `__tests__/t033-s3f-two-lines.test.ts`, `__tests__/t033-s3f-public-401.test.ts`.

Open: the failed-request box has no iOS announcement. No device check with VoiceOver or TalkBack.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
