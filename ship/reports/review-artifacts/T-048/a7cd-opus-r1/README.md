# Probes of the review of T-052 A7c and T-048 A7d (Opus, round 1), at ff150c47

Everything is drawn with React's own reconciler. No tracked file is changed; faults are put in while the source is read.
Run from `projects/yaarian/apps/mobile`:

    SLICE=walk ../../node_modules/.bin/jest --config ../../../../data/t048-a7cd-opus-r1/jest.config.js --runInBand opus-r1/<name>.test

| File | What it asks |
|---|---|
| `monkey.test.ts` | 286: random walks and every screen by hand. Also with `NODE_ENV=production`, and in strict mode |
| `crash.test.ts` | 286 in its first form |
| `watch.test.ts` | the one rule: counts for an hour, and random orders (F-T-048-508, 509) |
| `silence.test.ts` | nothing out and nothing in after five kinds of end; the small state (F-T-048-506, 507) |
| `joined.test.ts` | A7b1 and A7b2 together; the report's words |
| `given-up.test.ts` | 477 |
| `way-out.test.ts` | 476: storage error, start over, next start |
| `guards.test.ts` | 301 and the guards. Its last row is red because the probe rings the same call twice |
| `gone`, `orders`, `peer`, `doubt`, `edge`, `points`, `arrows`, `rest` | from the A7b review; the red rows are open MINOR points (287, 288) or a late frame that is now ignored (486) |
| `a6d/` | the other reviewer's probes, with `a6d/my.config.js` |

Faults: `faults.js` (w, n, e, t, r, p, s are of this review). Several at once, each with its own cache folder:

    SLICE=appside FAULTS=w1,w2 TESTS=a7dFixes,a7cFixes ../../node_modules/.bin/jest --config ../../../../data/t048-a7cd-opus-r1/many.config.js --maxWorkers=4

Each prints `fault <name> put in <file>`. Logs: `faults-w`, `faults-x`, `faults-y`, `faults-p`, `faults-p10`, `probe-faults`.
In `faults-x.log` the 24 red `a6d/register.test.ts` are only a wrong path of that folder under this configuration.
