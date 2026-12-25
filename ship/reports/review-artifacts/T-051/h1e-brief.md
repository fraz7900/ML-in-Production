# T-051 H1e: npm itself instead of our script, and a check that knows what belongs in (F-T-051-151 to 154)

H1d passed (`data/reviews/t051-h1d-opus-r1.json` in the main checkout; scripts in `ship/reports/review-artifacts/T-051/h1d-opus-r1/`). The reviewer found that `npm prune --omit=dev --ignore-scripts`, run after `rm -r apps`, leaves exactly the same 92 packages as our script, and that our script is dangerous when somebody starts it in a checkout.

**Same folder; branch** `agent/T-051-h1e-npm-prune` from `a3d5e412`.
1. **Try it in the image,** with the npm of the base image and from the result of the Dockerfile's own `npm ci`. If the packages are the same, `scripts/prune-runtime.mjs` and its line in `.dockerignore` go, and the Dockerfile's comment says in one sentence why the step is there. (Removing this file of our own from the branch is meant: `git rm` of exactly this one path.) If not, tell me the difference before you change anything.
2. **154:** `check-image.ts` compares the packages in the image with those that the lockfile marks as needed at run time for the server and shared: one too many or one missing is red, with its name. The list of tool names goes if this covers it. A deliberate fault for each side.
3. The two advisories that `npm ci` names in the BUILD stage: which packages, which severity, do they reach the image or the build's result? One sentence in the text; nothing is bumped here.
4. Build, `check:image`, `test:built`, the end-to-end run against the image once more. Docker as in `h1d-brief.md`, tag `yaarian-backend:t051-h1e`; an empty client config in your scratch, as you did.
About 60 lines. Checks, commands and the way to finish as in `h1d-brief.md`. Text `data/pr-t051-h1e-body.md`.
