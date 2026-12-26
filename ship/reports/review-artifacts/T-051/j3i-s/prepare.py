from pathlib import Path
import subprocess
d=Path('data/j3i-s')
p=Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051')
for folder, files in [('j3h-s','scan.mjs run.py timing.py config.mjs'),('j3h-o','run.mjs locks.mjs vitest.config.mjs child.mjs base27-lock-sites.ts')]:
 for f in files.split():
  s=(p/folder/f).read_text().replace('yaarian_j3hs_test','yaarian_j3is_test').replace('yaarian_j3ho_test','yaarian_j3is_test').replace('j3h-S','j3i-s').replace('j3h-O','j3i-s')
  if f=='scan.mjs':
   s=s.replace("'e25fc882'","'e25fc882','7fae2485'").replace("e25fc882 7fae2485'","e25fc882 7fae2485 head'")
  if f=='locks.mjs':s=s.replace('e25','7fae2485').replace('7fae2485-lock-sites.ts','7fae2485.mts')
  if f=='run.py':
   s=s[:s.index("  fault('oldOrder")] + """  fault('strippedOnly','lock-sites','...sqlStatements(code, unescaped), ','','lock-sites.test','560:')
  fault('noSilence',i,'proxy.silence();','',i,'falls silent')
  fault('writeFail',i,'await writeFile(preloadPath, preload);','throw new Error("simulated write failure");',i,'healthy SIGTERM')
  run('opus',['node',str(d/'run.mjs'),'commentsKept','midNoFile','midNoProxy','midDies','none','p542_five','p542_none','midNoStart'])
""" + s[s.index(' finally:\n  js(\'drop\''):]
   s=s.replace("TMPDIR=str(d)","TMPDIR=str(d),NODE_OPTIONS='--trace-warnings'")
  if f=='timing.py':
   s=s.replace('if (!hole) far.write(chunk);','if (!hole) to.write(chunk);').replace('if(armed && chunk.includes','if(armed && to===far && chunk.includes').replace('SIGNAL_EXIT_LIMIT_MS = 15_000','SIGNAL_EXIT_LIMIT_MS = 40_000')
   s=s.replace("'''if (!hole) to.write(chunk);","'''if (!hole) { to.write(chunk);").replace("}''').replace('silence:", "} }''').replace('silence:")
  (d/f).write_text(s)
