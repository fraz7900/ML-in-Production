# Addition to S6e2: the open points of S6e1's review (`data/reviews/t041-s6e1-0-opus-r1.json`, `-s6e1-opus-r1.json`)

As one commit before your slice's own commits:
1. **2241:** the step before a rollback past 032 in the backend README (switch practice calls off first), beside the paragraph for 030.
2. **2242:** a test: an account that replaces another on the same phone starts with the switch on.
3. **2237, 2238, two comments in `packages/shared/src/talk.ts`.** The orchestrator changes the contract; you carry in exactly this text, nothing else in that package. In the comment of `PracticeSettings`, replace the sentence "It ends no request that I was already shown, and no call; friends' calls still ring." by:

> It ends no request that I was already shown, and no call; friends' calls still ring. One thing can show: if I ask the asker myself while their request to me is held, mine is stored (201), where a shown one would have been a conflict (409). No event tells my other devices of a change: they see it at their next `GET /v1/me/practice`.

Keep the comment's line length; the shared package's tests and `build:shared` once.
