# Run from projects/yaarian with a worktree-local COREPACK_HOME and GUARD_PROBE_SCRATCH.
import os, pathlib, shutil, subprocess, tempfile, json
P=pathlib.Path
scratch=P(tempfile.mkdtemp(dir=os.environ['GUARD_PROBE_SCRATCH']))
assert subprocess.check_output(['pnpm','--version'],text=True).strip()=='11.29.0'
print('pnpm 11.29.0. calls counts guard pnpm launches. control is a separate config list after guard.')
real=shutil.which('pnpm')
wrapper=scratch/'pnpm'
wrapper.write_text('#!/bin/sh\necho call >> calls\nexec "$REAL_TOOL" "$@"\n')
wrapper.chmod(0o755)
fail=[]
def probe(label,y='',rc='',hook='probe.cjs',env=None,globalcfg='',mode='static',user='',badlist=False):
 d=scratch/label
 d.mkdir()
 for f in ['pnpm-workspace.yaml','pnpm-lock.yaml','package.json','.npmrc']:shutil.copy(f,d)
 shutil.copytree('scripts',d/'scripts')
 for f in ['apps','packages','services']:(d/f).mkdir()
 if badlist:
  with (d/'scripts/approved-release-age-exclude.txt').open('a') as file:file.write('zod@4.6.7\n')
 with (d/'pnpm-workspace.yaml').open('w' if label=='flow' else 'a') as file:file.write('\n'+y+'\n')
 with (d/'.npmrc').open('a') as file:file.write('\n'+rc+'\n')
 (d/hook).parent.mkdir(parents=True,exist_ok=True)
 (d/hook).write_text(("import fs from 'node:fs'; fs" if hook.endswith('mjs') else "require('node:fs')")+".appendFileSync(process.env.MARK,'loaded\\n');\n")
 (d/'xdg/pnpm').mkdir(parents=True)
 (d/'xdg/pnpm/config.yaml').write_text(globalcfg.replace('PATH_HERE',str(d/'probe.cjs')))
 (d/'home').mkdir()
 (d/'home/.npmrc').write_text(user)
 e=dict(os.environ,REAL_TOOL=real,PATH=str(scratch)+':'+os.environ['PATH'],XDG_CONFIG_HOME=str(d/'xdg'),HOME=str(d/'home'),MARK=str(d/'marker'))
 e.update(env or {})
 res=subprocess.run(['node','scripts/check-pnpm-guards.mjs'],cwd=d,env=e,capture_output=True,text=True)
 calls=len((d/'calls').read_text().splitlines()) if (d/'calls').exists() else 0
 ran=(d/'marker').exists()
 out=res.stdout+res.stderr
 leak=any(s.lower() in out.lower() for s in [str(d),os.environ['HOME'],'redactionCanary'])
 e['MARK']=str(d/'control')
 control=subprocess.run([real,'config','list','--json'],cwd=d,env=e,capture_output=True,text=True)
 routed='redactioncanary' in control.stdout.lower()
 print(label,'exit',res.returncode,'calls',calls,'marker',int(ran),'control',int((d/'control').exists()),'routeCanary',int(routed),'leak',int(leak),flush=True)
 if ran or leak or (mode=='static' and calls) or (mode!='info' and res.returncode!=1):fail.append(label)
for name,k in [('plain','pnpmfile'),('single',"'pnpmfile'"),('double','"pnpmfile"'),('complex','? pnpmfile\n'),('tag','!!str pnpmfile'),('hex',r'"pnpm\x66ile"'),('unicode',r'"pnpmfil\u0065"'),('alias','x: &k pnpmfile\n*k '),('anchor','&k pnpmfile'),('multidoc','---\npnpmfile'),('literal','? |-\n  pnpmfile\n'),('fold','? >-\n  pnpmfile\n'),('globalKey','globalPnpmfile'),('fallback','${UNLIKELY_TO_EXIST:-pnpmfile}'),('fallbackGlobal','${UNLIKELY_TO_EXIST:-globalPnpmfile}')]:
 probe(name,k+': ./probe.cjs')
probe('flow','{"pnpmfile":"./probe.cjs","ignoreScripts":true}')
probe('merge','x: &base {pnpmfile: ./probe.cjs}\n<<: *base')
probe('mergeInline','<<: {pnpmfile: ./probe.cjs}')
probe('blockValue','pnpmfile: |-\n  ./probe.cjs')
probe('configDeps','configDependencies: {}')
for ext in ['mjs','cjs']:
 probe('default'+ext,hook='.pnpmfile.'+ext)
 probe('relocated'+ext,'lockfileDir: sub',hook='sub/.pnpmfile.'+ext)
for key in ['pnpmfile','global-pnpmfile','globalPnpmfile','PNPMFILE','pnpmfile[]','configDependencies']:
 probe('rc'+key,rc=key+'=./probe.cjs',mode='static' if key in ['pnpmfile','global-pnpmfile'] else 'info')
for key in ['pnpm_config_pnpmfile','PNPM_CONFIG_PNPMFILE','PnpM_ConFig_PnpmFile','pnpm_config_global_pnpmfile','PNPM_CONFIG_GLOBAL_PNPMFILE','pnpm_config_globalPnpmfile','pnpm_config_config_dependencies','PNPM_CONFIG_CONFIG_DEPENDENCIES','npm_config_pnpmfile']:
 probe(key,env={key:'./probe.cjs' if 'file' in key.lower() else '{}'})
for key in ['pnpmfile','globalPnpmfile']:
 probe('xdg'+key,globalcfg=key+': PATH_HERE\n',mode='info' if key=='pnpmfile' else 'dynamic')
route='https://'+'redactionCanary'+'/'
probe('userRegistry',user='@babel:registry='+route,mode='dynamic')
probe('globalRegistry',globalcfg='registries:\n  "@babel": '+route,mode='dynamic')
probe('workspaceRegistry','registries:\n  "@babel": '+route)
probe('digestError',badlist=True,mode='dynamic')
print('failed',fail)
assert not fail
