# T-055 round 2, fresh Opus: probes

Head 5bc63404, after `npm --prefix projects/yaarian run build:shared`. No tracked file is changed. Node files run from the root of the folder, jest from this folder.

- `rules2.mjs`: new examples for the rules of the bio, a million random texts, every row of digits in Unicode, the worst time (`rules2.log`). `rules.mjs`: the examples of round 1. `node data/t055-opus-r2/rules2.mjs`
- `repair.mjs`: a repair of the number rule beside the real one: numbers that pass today, honest texts that are refused today.
- `contract.mjs`: round 1's probe of the contract at this head.
- `hermes2.js`: the patterns, compiled with hermesc (`hermes2.hbc`), not run.
- `form.test.ts`: "Edit your profile": leaving, saving, reading, with the real React. `people.test.ts`: unknown questions, the friends in 400 random orders, the joined profile. `dark.test.ts`: form, question, mistakes and profile in light and dark. `kit.ts`: the app root and a server whose answers can be held back.
- `probe.test.ts`, `late.test.ts`: round 1. What is red there now comes from the probes, not the app: chips are called "Music" (was "music"), the word "contact" is an allowed bio, a closed field is typed into.
- `faults.js`, `faulty.js`: changes put into the source in memory. `fixes` are suggested repairs. `loaded.txt` lists each one that was really put in; each has its own `cache/<name>`.

One run: `TESTS=form,people,dark FAULTS=none,fixes ../../../projects/yaarian/node_modules/.bin/jest --config jest.config.js --maxWorkers=4 --verbose`

Red at head on purpose: 14 of `form`, 1 of `people`. With `FAULTS=fixes` 4 of `form` stay red (not covered by my repairs): no "Back" while reading, a saving that is undone by the next one, "Back" while a saving runs that then fails, the same mistake said only once.

Logs: `probes3-r2.log` (the probes; its two red ones of `dark` were a mistake in my probe, `dark-r2.log` is the right run), `faults-r2.log` and `faults2.json` (the faults), `head-r2.log`, `shared-r2.log`, `typecheck-r2.log`, `lint-r2.log`.
