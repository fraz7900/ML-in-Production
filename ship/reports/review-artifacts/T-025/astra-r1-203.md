# F-T-025-203 — Moderation cannot deliver the end event to the deactivated account

Design test sketch at b3064cb, not executed.

Connect A and B and suspend B during an accepted call. Hold the revocation notification until event dispatch. Even with the socket still open, B fails authentication and closes without call.ended. Assert A receives ended and B closes. Repeat with a ring and a ban.
