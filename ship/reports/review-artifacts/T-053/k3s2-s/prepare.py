from pathlib import Path
here=Path(__file__).parent
src=Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053')
for seat, names in [('s',['runner.mjs','verify.probe.test.ts','vitest.config.mjs']),('o',['runner.mjs','people.probe.test.ts','notice.probe.test.ts','kit.ts','vitest.config.mjs','faults.mjs'])]:
 for name in names:
  s=(src/('k3s-'+seat)/name).read_text().replace('yaarian_k3so2_test','yaarian_k3s2s_test').replace('yaarian_k3ss_test','yaarian_k3s2s_test')
  if seat=='o':
   s=s.replace('vitest.config.mjs','opus.config.mjs')
   name={'runner.mjs':'opus.mjs','vitest.config.mjs':'opus.config.mjs'}.get(name,name)
  if name=='faults.mjs':
   s=s.replace('import { faults as builders } from "' + str(src)+'/k3s-build/faults.mjs";','const builders = {};')
   s=s.replace('export default {','''export default {
  leakDecision: ["menu","      decision = [];","      // retain decision across reports"],
  emptyPairOpensFinal: ["menu","pair = answer.view.samePair;", "pair = answer.view.samePair.length ? answer.view.samePair : view.samePair;"],''')
  (here/name).write_text(s)
