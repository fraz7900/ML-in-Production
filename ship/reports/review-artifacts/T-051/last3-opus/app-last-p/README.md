# Probes of part P (contract T-055, T-054 L4, T-055 b7 and b8), Opus, 2026-12-26

Heads: contract 43390d9d, L4 45e9a5ed, b7 3abecd70, b8 da1d7c6a. After each switch: `npm run build:shared` in `projects/yaarian`.
The folder must lie at `<worktree>/data/app-last-p` (paths are relative to it). `setup.mjs`, `edit1.mjs` and `edit2.mjs` copied and
adapted older probes; they have done their work and must not run again. No tracked file is touched: faults are put in while
jest reads the source (`look-r1/faulty.js`), and each prints `fault X put in FILE`.

## How to run (from the folder named, one at a time)
`J` stands for `../../../projects/yaarian/node_modules/.bin/jest`.
- Contract: `node rules3.mjs` (here); `node rules2.mjs`, `node contract.mjs` in `bio-r2`. `!!` marks an honest text that is refused.
- L4: in `look-r1`: `J --config jest.config.js l4 people draw dark-switch`; then `node measure.mjs --size=360,740 look-r1/pages/<page>.html`.
- b7: in `bio-r2`: `J --config jest.config.js form form7 dark people late`; in `look-r1`: `draw7`; in `astra-a11`: `J --config jest.config.js`.
- Faults: in `look-r1`: `FAULTS=a,b TESTS=walk,b7Fixes SLICE=b8 J --config many.config.js --maxWorkers=1 --forceExit`.
  Without `--forceExit` some faults leave a timer and jest does not end. Lists: `faults-l4.js`, `faults-b7.js` (b7, states), `faults-b8.js` (dead on one screen).
- Pairs of screen and button: `FAULTS=pairs TESTS=walk` as above writes `pairs.json` (a full path stands in the fault); `node pairs.mjs`.

## Red on purpose, or because the probe is old
- `people.test` "BLOCK ... red": F-T-054-36, belongs to A7k. `people.test` "Send" and `send.test` "QUESTION": the button has another name now, as wanted.
- `late.test` that types into a closed field, `form.test` "Save, Back, open again": Back and the fields wait while a saving runs (F-T-055-67).
- "the same mistake twice is said once on an iPhone": known since round 2.
- `astra-a11/look.test` looks for a reminder with an absolute place, which is gone; `check.test` D-528 and D-533 belong to other slices.

## Logs
rules3, rules2-r3, rules-r3, contract-r3 | l4-probes, l4-measure, l4-tests, l4-faults | b7-probes, b7-draw, b7-astra, b7-tests, b7-faults |
b8-tests, b8-pairs, b8-faults, b8-faults2. `tabsGrow` of L4 cannot be judged: look.test reads the source from the disk.
