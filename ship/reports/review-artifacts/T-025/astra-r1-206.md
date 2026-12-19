# F-T-025-206 — Existing token tests need new terminal expectations and a fresh block fixture

Design test sketch at b3064cb, not executed.

Run the existing mint tests after the state-first route and withdrawal changes. Expect not_accepted after withdrawal. Re-enable and accept a new call before blocking it in both directions. Require that new call to end and both token requests to return not_accepted. For the concurrent mint allow success before block or not_accepted after it.
