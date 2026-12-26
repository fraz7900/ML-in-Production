# Probes of the review of T-052 A7f and A7f2 and T-048 A7e (Opus, round 1)

Everything is drawn with React's own reconciler. No tracked file is changed; faults are put in while the source is read,
each with its own cache folder, and each prints that it was put in. Heads: 39e70e17 for A7f and A7f2, 15253178 for A7e.

| File | What it asks |
|---|---|
| `more.test.ts` | F-T-052-336 (first row, red); 289 beneath a call; 303 by finger |
| `timed.test.ts` | how long until a message is seen; orders; the search at a return; F-T-052-337 (sleep, red) |
| `thousand.js` | 1000 phones after an outage, before and after A7f (F-T-052-338). Plain `node` |
| `f2-faults.js`, `faulty.js` | the 48 faults against the app's tests; `fast` makes the waits short for the older probes |
| `app.ts` | the app with a server and connections of its own. `front()` waits for A7f's joining |
| `walk-faults.js`, `walk-faulty.js`, `walk.config.js` | the mistakes planted under A7e's walk: a, b, c, d |
| `joined/` | A7e's three files, to run over A7f2's app; fault `waits` corrects the waits (F-T-048-526) |
| `probes/` | a second copy of older probes with wrong paths; not used |

The settings are read from the environment: `FAULTS` (names, with commas), `JOINED` (the walk over A7f2's app), `REACT=app`
(React 19.3.0 for the walk). The other files are the older reviews' probes, which ran with `FAULT=fast`.

Logs: `walk-plain`, `walk-faults`, `walk-faults2`, `walk-1930`, `walk-joined`, `walk-waits`, `faults-f2`, `more`, `timed1`,
`old-probes`, `thousand`, `touched`, `type`, `lint`, `type-a7e`, `lint-a7e`. In `old-probes.log` two rows are red, both
known: the probe rings the same call twice, and a late frame is now ignored.
